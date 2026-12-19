import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const base = {
  baseUrl: "https://staging.example.com",
  specPath: "./openapi.json",
  authorized: true as const,
};

describe("loadConfig", () => {
  it("applies defaults for omitted options", () => {
    const config = loadConfig(base);
    expect(config.concurrency).toBe(8);
    expect(config.rateLimitBurst).toBe(20);
    expect(config.timeoutMs).toBe(10_000);
    expect(config.failOn).toBe("fail");
    expect(config.json).toBe(false);
    expect(config.tokens).toEqual({});
    expect(config.authHeaders).toEqual({});
    expect(config.include).toEqual([]);
    expect(config.exclude).toEqual([]);
    expect(config.ignore).toEqual([]);
    expect(config.only).toEqual([]);
    expect(config.skip).toEqual([]);
  });

  it("passes through filters, auth headers, and ignore rules", () => {
    const config = loadConfig({
      ...base,
      include: ["/v1/**"],
      exclude: ["/admin/**"],
      ignore: ["rate-limit:*"],
      authHeaders: { a: { "X-API-Key": "K" } },
    });
    expect(config.include).toEqual(["/v1/**"]);
    expect(config.exclude).toEqual(["/admin/**"]);
    expect(config.ignore).toEqual(["rate-limit:*"]);
    expect(config.authHeaders.a).toEqual({ "X-API-Key": "K" });
  });

  it("refuses to run without the authorization affirmation", () => {
    expect(() => loadConfig({ ...base, authorized: undefined })).toThrow(
      /authorized/i,
    );
  });

  it("rejects an invalid base URL", () => {
    expect(() =>
      loadConfig({ ...base, baseUrl: "not-a-url" }),
    ).toThrow(/baseUrl/);
  });

  it("caps rateLimitBurst at 100", () => {
    expect(() =>
      loadConfig({ ...base, rateLimitBurst: 500 }),
    ).toThrow(/rateLimitBurst/);
  });

  it("caps concurrency at 20", () => {
    expect(() => loadConfig({ ...base, concurrency: 999 })).toThrow(
      /concurrency/,
    );
  });

  it("passes through provided values", () => {
    const config = loadConfig({
      ...base,
      tokens: { a: "TA", b: "TB" },
      concurrency: 4,
      failOn: "warn",
      json: true,
    });
    expect(config.tokens).toEqual({ a: "TA", b: "TB" });
    expect(config.concurrency).toBe(4);
    expect(config.failOn).toBe("warn");
    expect(config.json).toBe(true);
  });
});
