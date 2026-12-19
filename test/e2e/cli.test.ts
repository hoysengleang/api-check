import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import type { JsonReport } from "../../src/report/json.js";
import { startMockApi } from "./mock-api.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "apicheck-cli-"));

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  ({ server, baseUrl } = await startMockApi(0, "/api/v1"));
});

afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run the real CLI entry point in its own process. */
function cli(...args: string[]): Promise<CliResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--import", "tsx", "src/index.ts", ...args],
      { cwd: ROOT },
      (err, stdout, stderr) =>
        resolve({ code: err ? Number(err.code) : 0, stdout, stderr }),
    );
  });
}

function scan(...args: string[]): Promise<CliResult> {
  return cli(
    "scan",
    baseUrl,
    "--spec",
    "test/fixtures/openapi.json",
    "--i-am-authorized",
    "--json",
    ...args,
  );
}

function checksIn(result: CliResult): string[] {
  const report = JSON.parse(result.stdout) as JsonReport;
  return [...new Set(report.findings.map((f) => f.check))].sort();
}

describe("apicheck CLI", () => {
  it("prints the package version", async () => {
    expect((await cli("--version")).stdout.trim()).toBe(pkg.version);
  });

  it("finds IDOR and BFLA under a base path with custom auth headers", async () => {
    const result = await scan(
      ...["--auth-header-a", "X-API-Key: KEY_A"],
      ...["--auth-header-b", "X-API-Key: KEY_B"],
      ...["--only", "idor", "--only", "bfla"],
    );
    expect(result.code).toBe(1);
    const { findings } = JSON.parse(result.stdout) as JsonReport;
    expect(findings.map((f) => [f.check, f.severity])).toEqual([
      ["idor", "fail"],
      ["bfla", "fail"],
    ]);
  });

  it.each([
    ["--concurrency", "abc"],
    ["--concurrency", "8abc"],
    ["--rate-limit-burst", "1.5"],
    ["--timeout", "0"],
    ["--timeout", ""],
  ])("rejects %s %j with a clear error and exit code 2", async (flag, value) => {
    const result = await scan(flag, value);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(
      `${flag} must be a positive whole number, got "${value}"`,
    );
    expect(result.stdout).toBe("");
  });

  it.each(["--only", "--skip"])("rejects an unknown check in %s", async (flag) => {
    const result = await scan(flag, "idro");
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/Unknown check.*"idro".*shadow-endpoints/);
    expect(result.stdout).toBe("");
  });

  it("reads only/skip from the config file and lets flags override them", async () => {
    const path = join(dir, "config.json");
    writeFileSync(path, JSON.stringify({ only: ["cors", "inventory-drift"], skip: ["cors"] }));
    expect(checksIn(await scan("--config", path))).toEqual(["inventory-drift"]);
    expect(checksIn(await scan("--config", path, "--skip", "inventory-drift"))).toEqual(["cors"]);

    writeFileSync(path, JSON.stringify({ skip: ["idro"] }));
    expect((await scan("--config", path)).code).toBe(2);
  });

  it.each(["SECRET123", ": SECRET123", "Bearer SECRET123: x"])(
    "never prints the value of a malformed auth header (%j)",
    async (header) => {
      const result = await scan("--auth-header-a", header);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('--auth-header-a must look like "Name: Value"');
      expect(result.stdout + result.stderr).not.toContain("SECRET123");
    },
  );

  it("writes large piped output completely", async () => {
    const operations = Array.from({ length: 600 }, (_, i) => [
      `/items-${i}`,
      { get: { deprecated: true, responses: { 200: { description: "ok" } } } },
    ]);
    const spec = join(dir, "large.json");
    writeFileSync(
      spec,
      JSON.stringify({
        openapi: "3.0.0",
        info: { title: "large", version: "1" },
        paths: Object.fromEntries(operations),
      }),
    );
    const result = await scan("--spec", spec, "--only", "inventory-drift");
    expect(result.stdout.length).toBeGreaterThan(64 * 1024);
    const { findings } = JSON.parse(result.stdout) as JsonReport;
    expect(findings.length).toBeGreaterThanOrEqual(600);
  });

  it("exits 2 but still reports when the API never responds", async () => {
    const result = await cli(
      ...["scan", "http://127.0.0.1:1", "--spec", "test/fixtures/openapi.json"],
      ...["--i-am-authorized", "--json", "--only", "cors"],
    );
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("No response from http://127.0.0.1:1");
    expect(checksIn(result)).toEqual(["cors"]);
  });

  it("exits 2 when no selected check applies", async () => {
    const result = await scan("--only", "idor"); // no identities given
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Nothing was tested");
  });

  it("exits 2 when the filters leave no endpoints", async () => {
    const result = await scan("--include", "/typo/**");
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("No endpoints to scan");
  });

  it("rejects a timeout too large for a timer", async () => {
    const result = await scan("--timeout", "4294967296");
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("timeoutMs");
  });
});
