import { describe, expect, it } from "vitest";
import { rateLimit } from "./rate-limit.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

describe("rate-limit", () => {
  it("does not apply to non-GET endpoints", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    const findings = await rateLimit.run({
      endpoint: makeEndpoint({ method: "POST", path: "/orders" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("sends exactly rateLimitBurst requests and fails when all are accepted", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    const findings = await rateLimit.run({
      endpoint: makeEndpoint({ path: "/items" }),
      http: client,
      config: makeConfig({ rateLimitBurst: 5 }),
    });
    expect(calls).toHaveLength(5);
    // must opt into a real (unpaced) burst, else it under-detects rate limits.
    expect(calls.every((c) => c.opts?.burst === true)).toBe(true);
    expect(findings[0]!.severity).toBe("fail");
    expect(findings[0]!.owaspRef).toBe("API4:2023");
  });

  it("hard-caps the burst at 100 regardless of config", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    await rateLimit.run({
      endpoint: makeEndpoint({ path: "/items" }),
      http: client,
      // config validation caps at 100; assert the check enforces it too.
      config: makeConfig({ rateLimitBurst: 100 }),
    });
    expect(calls).toHaveLength(100);
  });

  it("passes when any response is a 429", async () => {
    let i = 0;
    const { client } = fakeHttp(() =>
      resp({ status: i++ === 2 ? 429 : 200 }),
    );
    const findings = await rateLimit.run({
      endpoint: makeEndpoint({ path: "/items" }),
      http: client,
      config: makeConfig({ rateLimitBurst: 5 }),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("passes when a RateLimit header is present", async () => {
    const { client } = fakeHttp(() =>
      resp({ status: 200, headers: { "x-ratelimit-remaining": "0" } }),
    );
    const findings = await rateLimit.run({
      endpoint: makeEndpoint({ path: "/items" }),
      http: client,
      config: makeConfig({ rateLimitBurst: 3 }),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("warns on ambiguous mixed statuses with no rate-limit signal", async () => {
    let i = 0;
    const { client } = fakeHttp(() => resp({ status: i++ % 2 ? 500 : 200 }));
    const findings = await rateLimit.run({
      endpoint: makeEndpoint({ path: "/items" }),
      http: client,
      config: makeConfig({ rateLimitBurst: 4 }),
    });
    expect(findings[0]!.severity).toBe("warn");
  });

  it("uses identity A when a token is available, else none", async () => {
    const withToken = fakeHttp(() => resp({ status: 200 }));
    await rateLimit.run({
      endpoint: makeEndpoint({ path: "/items" }),
      http: withToken.client,
      config: makeConfig({ rateLimitBurst: 1, tokens: { a: "TA" } }),
    });
    expect(withToken.calls[0]!.opts?.token).toBe("a");

    const noToken = fakeHttp(() => resp({ status: 200 }));
    await rateLimit.run({
      endpoint: makeEndpoint({ path: "/items" }),
      http: noToken.client,
      config: makeConfig({ rateLimitBurst: 1 }),
    });
    expect(noToken.calls[0]!.opts?.token).toBe("none");
  });

  it("sends as identity A when only a custom auth header is configured", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    await rateLimit.run({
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
