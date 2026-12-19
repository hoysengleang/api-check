import { describe, expect, it } from "vitest";
import { bfla } from "./bfla.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

const adminEndpoint = () =>
  makeEndpoint({ path: "/admin/config", requiresAuth: true });
const withB = () => makeConfig({ tokens: { a: "TA", b: "TB" } });

describe("bfla", () => {
  it("skips without a second identity", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    const findings = await bfla.run({
      endpoint: adminEndpoint(),
      http: client,
      config: makeConfig({ tokens: { a: "TA" } }),
    });
    expect(findings).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("skips non-privileged paths", async () => {
    const { client } = fakeHttp(() => resp({ status: 200 }));
    const findings = await bfla.run({
      endpoint: makeEndpoint({ path: "/users/{id}", requiresAuth: true }),
      http: client,
      config: withB(),
    });
    expect(findings).toEqual([]);
  });

  it("skips endpoints that don't require auth", async () => {
    const { client } = fakeHttp(() => resp({ status: 200 }));
    const findings = await bfla.run({
      endpoint: makeEndpoint({ path: "/admin/config", requiresAuth: false }),
      http: client,
      config: withB(),
    });
    expect(findings).toEqual([]);
  });

  it("fails when token B is authorized on a privileged endpoint", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    const findings = await bfla.run({
      endpoint: adminEndpoint(),
      http: client,
      config: withB(),
    });
    expect(findings[0]!.severity).toBe("fail");
    expect(findings[0]!.owaspRef).toBe("API5:2023");
    expect(calls[0]!.opts?.token).toBe("b");
  });

  it("runs with a custom auth header for identity B", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    const findings = await bfla.run({
      endpoint: adminEndpoint(),
      http: client,
      config: makeConfig({ authHeaders: { b: { "X-API-Key": "KB" } } }),
    });
    expect(findings[0]?.severity).toBe("fail");
    expect(calls[0]!.opts?.token).toBe("b");
  });

  it("passes when token B is denied", async () => {
    const { client } = fakeHttp(() => resp({ status: 403 }));
    const findings = await bfla.run({
      endpoint: adminEndpoint(),
      http: client,
      config: withB(),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("is inconclusive on other statuses", async () => {
    const { client } = fakeHttp(() => resp({ status: 500 }));
    const findings = await bfla.run({
      endpoint: adminEndpoint(),
      http: client,
      config: withB(),
    });
    expect(findings[0]!.severity).toBe("warn");
  });
});
