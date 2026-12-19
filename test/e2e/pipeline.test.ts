import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { discoverEndpoints } from "../../src/discovery/openapi.js";
import { HttpClient } from "../../src/http/client.js";
import { loadConfig } from "../../src/config.js";
import { runChecks } from "../../src/runner.js";
import { decideExitCode } from "../../src/exit-code.js";
import type { Finding, Severity } from "../../src/checks/types.js";
import { startMockApi } from "./mock-api.js";

const SPEC = fileURLToPath(
  new URL("../fixtures/openapi.json", import.meta.url),
);

let server: Server;
let baseUrl: string;
let findings: Finding[];

beforeAll(async () => {
  const mock = await startMockApi();
  server = mock.server;
  baseUrl = mock.baseUrl;

  const config = loadConfig({
    baseUrl,
    specPath: SPEC,
    tokens: { a: "TOKEN_A", b: "TOKEN_B" },
    concurrency: 8,
    rateLimitBurst: 5,
    authorized: true,
  });

  const endpoints = await discoverEndpoints(config.specPath);
  const http = new HttpClient({
    baseUrl: config.baseUrl,
    tokens: config.tokens,
    timeoutMs: config.timeoutMs,
    concurrency: config.concurrency,
    minIntervalMs: 0,
  });
  findings = await runChecks(endpoints, http, config);
}, 30_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function severityOf(check: string, endpoint: string): Severity | undefined {
  return findings.find((f) => f.check === check && f.endpoint === endpoint)
    ?.severity;
}

describe("end-to-end scan against the mock API", () => {
  it("discovers and checks every endpoint", () => {
    expect(findings.length).toBeGreaterThan(0);
  });

  it("flags the unauthenticated collection (missing-auth fail)", () => {
    expect(severityOf("missing-auth", "GET /users")).toBe("fail");
  });

  it("passes missing-auth where the id route rejects anonymous reads", () => {
    expect(severityOf("missing-auth", "GET /users/{id}")).toBe("pass");
  });

  it("detects the IDOR on the id route (fail)", () => {
    expect(severityOf("idor", "GET /users/{id}")).toBe("fail");
  });

  it("detects the exposed password field (excessive-data fail)", () => {
    expect(severityOf("excessive-data", "GET /users/{id}")).toBe("fail");
  });

  it("detects reflective CORS with credentials (cors fail)", () => {
    expect(severityOf("cors", "GET /public/info")).toBe("fail");
  });

  it("flags the insecure session cookie (cookie-flags warn)", () => {
    expect(severityOf("cookie-flags", "GET /session")).toBe("warn");
  });

  it("flags the X-Powered-By leak (info-disclosure warn)", () => {
    expect(severityOf("info-disclosure", "GET /users")).toBe("warn");
  });

  it("detects the BFLA on the admin route (fail)", () => {
    expect(severityOf("bfla", "GET /admin/config")).toBe("fail");
  });

  it("detects rate limiting on /health (pass)", () => {
    expect(severityOf("rate-limit", "GET /health")).toBe("pass");
  });

  it("flags missing rate limiting elsewhere (fail)", () => {
    expect(severityOf("rate-limit", "GET /users")).toBe("fail");
  });

  it("passes security-headers where all headers are present", () => {
    expect(severityOf("security-headers", "GET /public/info")).toBe("pass");
  });

  it("warns on missing security headers", () => {
    expect(severityOf("security-headers", "GET /health")).toBe("warn");
  });

  it("finds an undocumented endpoint (shadow-endpoints fail)", () => {
    expect(severityOf("shadow-endpoints", "GET /debug")).toBe("fail");
  });

  it("flags the deprecated-but-live endpoint (inventory-drift warn)", () => {
    expect(severityOf("inventory-drift", "GET /legacy")).toBe("warn");
  });

  it("exits non-zero because failures exist", () => {
    expect(decideExitCode(findings, "fail")).toBe(1);
  });
});

describe("end-to-end scan with a base path and API-key identities", () => {
  let prefixed: Finding[];
  let prefixedServer: Server;

  beforeAll(async () => {
    const mock = await startMockApi(0, "/api/v1");
    prefixedServer = mock.server;
    const config = loadConfig({
      baseUrl: mock.baseUrl,
      specPath: SPEC,
      authHeaders: { a: { "X-API-Key": "KEY_A" }, b: { "X-API-Key": "KEY_B" } },
      rateLimitBurst: 5,
      authorized: true,
    });
    const http = new HttpClient({
      baseUrl: config.baseUrl,
      tokens: config.tokens,
      authHeaders: config.authHeaders,
      timeoutMs: config.timeoutMs,
    });
    prefixed = await runChecks(
      await discoverEndpoints(config.specPath),
      http,
      config,
    );
  }, 30_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => prefixedServer.close(() => resolve()));
  });

  it.each([
    ["missing-auth", "GET /users", "fail"],
    ["missing-auth", "GET /users/{id}", "pass"],
    ["idor", "GET /users/{id}", "fail"],
    ["bfla", "GET /admin/config", "fail"],
    ["excessive-data", "GET /users/{id}", "fail"],
    ["shadow-endpoints", "GET /debug", "fail"],
  ])("%s on %s is %s", (check, endpoint, severity) => {
    const hit = prefixed.find((f) => f.check === check && f.endpoint === endpoint);
    expect(hit?.severity).toBe(severity);
  });
});
