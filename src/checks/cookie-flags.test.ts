import { describe, expect, it } from "vitest";
import { cookieFlags } from "./cookie-flags.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

describe("cookie-flags", () => {
  it("does not apply when no cookie is set", async () => {
    const { client } = fakeHttp(() => resp({ setCookies: [] }));
    const findings = await cookieFlags.run({
      endpoint: makeEndpoint({ path: "/x" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings).toEqual([]);
  });

  it("warns and names each missing flag", async () => {
    const { client } = fakeHttp(() =>
      resp({ setCookies: ["sid=abc; Path=/"] }),
    );
    const findings = await cookieFlags.run({
      endpoint: makeEndpoint({ path: "/session" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("Secure");
    expect(findings[0]!.message).toContain("HttpOnly");
    expect(findings[0]!.message).toContain("SameSite");
  });

  it("passes a fully-hardened cookie", async () => {
    const { client } = fakeHttp(() =>
      resp({ setCookies: ["sid=abc; Path=/; Secure; HttpOnly; SameSite=Lax"] }),
    );
    const findings = await cookieFlags.run({
      endpoint: makeEndpoint({ path: "/session" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("flags the offending cookie when multiple are set", async () => {
    const { client } = fakeHttp(() =>
      resp({
        setCookies: [
          "good=1; Secure; HttpOnly; SameSite=Strict",
          "bad=2; Path=/",
        ],
      }),
    );
    const findings = await cookieFlags.run({
      endpoint: makeEndpoint({ path: "/session" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("bad:");
    expect(findings[0]!.message).not.toContain("good:");
  });

  it("sends as identity A when only a custom auth header is configured", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    await cookieFlags.run({
      endpoint: makeEndpoint({ path: "/items" }),
      http: client,
      config: makeConfig({
        rateLimitBurst: 1,
        authHeaders: { a: { "X-API-Key": "KA" } },
      }),
    });
    expect(calls[0]!.opts?.token).toBe("a");
  });
});
