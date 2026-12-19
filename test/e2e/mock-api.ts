import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A deliberately-flawed mock API used only for end-to-end tests. Each route
 * exercises a different check outcome:
 *
 * - GET /health       → no security headers; rate-limited after 3 hits
 * - GET /public/info  → full security headers; reflective CORS w/ credentials
 * - GET /session      → sets an insecure cookie (no Secure/HttpOnly/SameSite)
 * - GET /legacy       → deprecated in the spec, still 200 (inventory-drift)
 * - GET /users        → 200 with no auth (missing-auth); leaks X-Powered-By
 * - GET /users/{id}   → 401 anon, else 200 with a `password` field (IDOR + data)
 * - GET /admin/config → privileged; 200 for ANY valid token (BFLA)
 * - POST /orders      → POST only (GET yields 405)
 * - GET /debug, /actuator/env → undocumented, present (shadow-endpoints)
 */
export const VALID_TOKENS = new Set(["Bearer TOKEN_A", "Bearer TOKEN_B"]);
/** The same two identities for APIs that use `X-API-Key` instead of Bearer. */
export const VALID_API_KEYS = new Set(["KEY_A", "KEY_B"]);

/** With `basePath` (e.g. "/api/v1") every route lives under it; all else is 404. */
export async function startMockApi(port = 0, basePath = ""): Promise<{
  server: Server;
  baseUrl: string;
}> {
  let healthHits = 0;

  const server = createServer((req, res) => {
    const fullPath = new URL(req.url ?? "/", "http://localhost").pathname;
    const path = fullPath.startsWith(`${basePath}/`)
      ? fullPath.slice(basePath.length)
      : "(outside base path)";
    const method = req.method ?? "GET";
    const authenticated =
      VALID_TOKENS.has(req.headers.authorization ?? "") ||
      VALID_API_KEYS.has(String(req.headers["x-api-key"] ?? ""));
    const origin = req.headers.origin;

    const send = (
      status: number,
      headers: Record<string, string>,
      body?: unknown,
    ): void => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };

    if (path === "/health" && method === "GET") {
      healthHits += 1;
      if (healthHits > 3) {
        send(429, { "retry-after": "1" }, { error: "rate limited" });
        return;
      }
      send(200, {}, { status: "ok" });
      return;
    }

    if (path === "/public/info" && method === "GET") {
      // Full security headers, but reflective CORS with credentials (a bug).
      send(
        200,
        {
          "strict-transport-security": "max-age=31536000",
          "x-content-type-options": "nosniff",
          "x-frame-options": "DENY",
          "access-control-allow-origin": origin ?? "*",
          "access-control-allow-credentials": "true",
        },
        { info: "public" },
      );
      return;
    }

    if (path === "/session" && method === "GET") {
      send(200, { "set-cookie": "sid=abc123; Path=/" }, { ok: true });
      return;
    }

    if (path === "/legacy" && method === "GET") {
      send(200, {}, { note: "still here" });
      return;
    }

    if (path === "/users" && method === "GET") {
      // BUG: returns data with no authentication; also leaks the stack.
      send(200, { "x-powered-by": "Express" }, [{ id: "alice" }, { id: "bob" }]);
      return;
    }

    const userMatch = /^\/users\/([^/]+)$/.exec(path);
    if (userMatch && method === "GET") {
      if (!authenticated) {
        send(401, {}, { error: "unauthorized" });
        return;
      }
      // BUGS: any valid token reads any user (BOLA), and password is exposed.
      send(200, {}, {
        id: userMatch[1],
        email: `${userMatch[1]}@example.com`,
        password: "hunter2",
      });
      return;
    }

    if (path === "/admin/config" && method === "GET") {
      if (!authenticated) {
        send(401, {}, { error: "unauthorized" });
        return;
      }
      // BUG: any authenticated token reaches an admin function (BFLA).
      send(200, {}, { setting: "value" });
      return;
    }

    if (path === "/orders") {
      if (method === "POST") {
        send(201, {}, { id: "o1" });
        return;
      }
      send(405, {}, { error: "method not allowed" });
      return;
    }

    // Undocumented endpoints that respond (shadow-endpoints).
    if (path === "/debug" && method === "GET") {
      send(200, {}, { debug: true });
      return;
    }
    if (path === "/actuator/env" && method === "GET") {
      send(401, {}, { error: "unauthorized" });
      return;
    }

    send(404, {}, { error: "not found" });
  });

  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const bound = (server.address() as AddressInfo).port;
  return { server, baseUrl: `http://127.0.0.1:${bound}${basePath}` };
}
