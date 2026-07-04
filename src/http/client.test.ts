import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HttpClient, type HttpRequestOptions } from "./client.js";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/big") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("a".repeat(5000));
      return;
    }
    // Echo back the observed method and Authorization header.
    res.writeHead(200, {
      "content-type": "application/json",
      "x-test": "yes",
    });
    res.end(
      JSON.stringify({
        method: req.method,
        auth: req.headers.authorization ?? null,
        apiKey: req.headers["x-api-key"] ?? null,
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function client(overrides = {}): HttpClient {
  return new HttpClient({
    baseUrl,
    tokens: { a: "TOKEN_A", b: "TOKEN_B" },
    timeoutMs: 3000,
    ...overrides,
  });
}

describe("HttpClient", () => {
  it("performs a GET and normalizes headers to lower-case", async () => {
    const res = await client().request("/echo");
    expect(res.status).toBe(200);
    expect(res.headers["x-test"]).toBe("yes");
    expect(JSON.parse(res.bodyText).method).toBe("GET");
    expect(typeof res.elapsedMs).toBe("number");
  });

  it("injects the Authorization header for a token label", async () => {
    const res = await client().request("/echo", { token: "a" });
    expect(JSON.parse(res.bodyText).auth).toBe("Bearer TOKEN_A");
  });

  it("sends no Authorization header for token 'none'", async () => {
    const res = await client().request("/echo", { token: "none" });
    expect(JSON.parse(res.bodyText).auth).toBeNull();
  });

  it("uses a custom auth header for an identity instead of Bearer", async () => {
    const c = new HttpClient({
      baseUrl,
      tokens: { a: "TOKEN_A" },
      authHeaders: { a: { "X-API-Key": "SECRET" } },
      timeoutMs: 3000,
    });
    const res = await c.request("/echo", { token: "a" });
    const body = JSON.parse(res.bodyText);
    expect(body.apiKey).toBe("SECRET");
    expect(body.auth).toBeNull(); // custom header replaces Bearer
  });

  it("refuses unsafe methods through request()", () => {
    const opts = { method: "DELETE" } as unknown as HttpRequestOptions;
    expect(() => client().request("/echo", opts)).toThrow(/unsafe method/i);
  });

  it("allows non-safe methods only via unsafeRequest()", async () => {
    const res = await client().unsafeRequest("/echo", { method: "POST" });
    expect(JSON.parse(res.bodyText).method).toBe("POST");
  });

  it("caps the response body at maxBodyBytes", async () => {
    const res = await client({ maxBodyBytes: 100 }).request("/big");
    expect(res.bodyText.length).toBe(100);
  });

  it("paces request starts by at least minIntervalMs", async () => {
    const c = client({ minIntervalMs: 40, concurrency: 8 });
    const started = Date.now();
    await Promise.all([
      c.request("/echo"),
      c.request("/echo"),
      c.request("/echo"),
    ]);
    // 3 requests spaced ≥40ms apart ⇒ at least ~80ms for the 2nd and 3rd starts.
    expect(Date.now() - started).toBeGreaterThanOrEqual(70);
  });

  it("skips pacing for burst requests so they run in parallel", async () => {
    const c = client({ minIntervalMs: 40, concurrency: 8 });
    const started = Date.now();
    await Promise.all([
      c.request("/echo", { burst: true }),
      c.request("/echo", { burst: true }),
      c.request("/echo", { burst: true }),
    ]);
    // No pacing ⇒ all three go at once, well under the paced ~80ms floor.
    expect(Date.now() - started).toBeLessThan(60);
  });
});
