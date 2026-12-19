import { describe, expect, it } from "vitest";
import { excessiveData } from "./excessive-data.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

describe("excessive-data", () => {
  it("does not apply to non-GET endpoints", async () => {
    const { client, calls } = fakeHttp(() => resp());
    const findings = await excessiveData.run({
      endpoint: makeEndpoint({ method: "POST", path: "/orders" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("fails when a high-risk field is exposed", async () => {
    const { client, calls } = fakeHttp(() =>
      resp({ bodyText: JSON.stringify({ id: 1, password_hash: "x" }) }),
    );
    const findings = await excessiveData.run({
      endpoint: makeEndpoint({ path: "/users/{id}", pathParams: ["id"] }),
      http: client,
      config: makeConfig({ tokens: { a: "TA" } }),
    });
    expect(findings[0]!.severity).toBe("fail");
    expect(findings[0]!.message).toContain("passwordhash");
    expect(calls[0]!.opts?.token).toBe("a");
  });

  it("finds sensitive fields nested inside arrays/objects", async () => {
    const { client } = fakeHttp(() =>
      resp({
        bodyText: JSON.stringify({ items: [{ profile: { ssn: "123" } }] }),
      }),
    );
    const findings = await excessiveData.run({
      endpoint: makeEndpoint({ path: "/users" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("fail");
    expect(findings[0]!.message).toContain("ssn");
  });

  it("warns on medium-risk fields", async () => {
    const { client } = fakeHttp(() =>
      resp({ bodyText: JSON.stringify({ id: 1, accessToken: "abc" }) }),
    );
    const findings = await excessiveData.run({
      endpoint: makeEndpoint({ path: "/users" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("warn");
  });

  it("passes on a clean JSON body", async () => {
    const { client } = fakeHttp(() =>
      resp({ bodyText: JSON.stringify({ id: 1, name: "Alice" }) }),
    );
    const findings = await excessiveData.run({
      endpoint: makeEndpoint({ path: "/users" }),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("returns nothing for non-2xx or non-JSON responses", async () => {
    const err = fakeHttp(() => resp({ status: 500, bodyText: "boom" }));
    expect(
      await excessiveData.run({
        endpoint: makeEndpoint({ path: "/x" }),
        http: err.client,
        config: makeConfig(),
      }),
    ).toEqual([]);

    const html = fakeHttp(() => resp({ status: 200, bodyText: "<html>" }));
    expect(
      await excessiveData.run({
        endpoint: makeEndpoint({ path: "/x" }),
        http: html.client,
        config: makeConfig(),
      }),
    ).toEqual([]);
  });

  it("sends as identity A when only a custom auth header is configured", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    await excessiveData.run({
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
