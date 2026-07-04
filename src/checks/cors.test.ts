import { describe, expect, it } from "vitest";
import { cors } from "./cors.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

const PROBE = "https://apicheck-cors-probe.invalid";

describe("cors", () => {
  it("does not apply to non-GET endpoints", async () => {
    const { client, calls } = fakeHttp(() => resp());
    const findings = await cors.run({
      endpoint: makeEndpoint({ method: "POST", path: "/orders" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("sends an arbitrary Origin header", async () => {
    const { client, calls } = fakeHttp(() => resp({ headers: {} }));
    await cors.run({
      endpoint: makeEndpoint({ path: "/x" }),
      http: client,
      config: makeConfig(),
    });
    expect(calls[0]!.opts?.headers?.["origin"]).toBe(PROBE);
  });

  it("fails when it reflects the origin with credentials", async () => {
    const { client } = fakeHttp(() =>
      resp({
        headers: {
          "access-control-allow-origin": PROBE,
          "access-control-allow-credentials": "true",
        },
      }),
    );
    const findings = await cors.run({
      endpoint: makeEndpoint({ path: "/x" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("fail");
  });

  it("warns when it reflects the origin without credentials", async () => {
    const { client } = fakeHttp(() =>
      resp({ headers: { "access-control-allow-origin": PROBE } }),
    );
    const findings = await cors.run({
      endpoint: makeEndpoint({ path: "/x" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("warn");
  });

  it("warns on wildcard CORS", async () => {
    const { client } = fakeHttp(() =>
      resp({ headers: { "access-control-allow-origin": "*" } }),
    );
    const findings = await cors.run({
      endpoint: makeEndpoint({ path: "/x" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("warn");
  });

  it("passes when CORS is restrictive", async () => {
    const { client } = fakeHttp(() =>
      resp({
        headers: { "access-control-allow-origin": "https://trusted.example" },
      }),
    );
    const findings = await cors.run({
      endpoint: makeEndpoint({ path: "/x" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("pass");
  });
});
