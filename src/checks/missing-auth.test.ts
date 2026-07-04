import { describe, expect, it } from "vitest";
import { missingAuth } from "./missing-auth.js";
import {
  fakeHttp,
  makeConfig,
  makeEndpoint,
  resp,
} from "../../test/helpers.js";

const authEndpoint = () =>
  makeEndpoint({ path: "/users/{id}", pathParams: ["id"], requiresAuth: true });

describe("missing-auth", () => {
  it("does not apply to endpoints that don't require auth", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    const findings = await missingAuth.run({
      endpoint: makeEndpoint({ requiresAuth: false }),
      http: client,
      config: makeConfig(),
    });
    expect(findings).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("fails when an auth-required endpoint returns 2xx unauthenticated", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    const findings = await missingAuth.run({
      endpoint: authEndpoint(),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("fail");
    expect(calls[0]!.opts?.token).toBe("none");
  });

  it("passes on a 401", async () => {
    const { client } = fakeHttp(() => resp({ status: 401 }));
    const findings = await missingAuth.run({
      endpoint: authEndpoint(),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("passes on a 403", async () => {
    const { client } = fakeHttp(() => resp({ status: 403 }));
    const findings = await missingAuth.run({
      endpoint: authEndpoint(),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("pass");
  });

  it("is inconclusive (warn) on a 404", async () => {
    const { client } = fakeHttp(() => resp({ status: 404 }));
    const findings = await missingAuth.run({
      endpoint: authEndpoint(),
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("404");
  });

  it("maps auth-flavored paths to API2 and others to API5", async () => {
    const { client } = fakeHttp(() => resp({ status: 401 }));
    const authRef = await missingAuth.run({
      endpoint: makeEndpoint({ path: "/auth/token", requiresAuth: true }),
      http: client,
      config: makeConfig(),
    });
    const objRef = await missingAuth.run({
      endpoint: authEndpoint(),
      http: client,
      config: makeConfig(),
    });
    expect(authRef[0]!.owaspRef).toBe("API2:2023");
    expect(objRef[0]!.owaspRef).toBe("API5:2023");
  });

  it("probes an unsafe-method endpoint with a safe GET", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 401 }));
    await missingAuth.run({
      endpoint: makeEndpoint({
        method: "POST",
        path: "/orders",
        requiresAuth: true,
      }),
      http: client,
      config: makeConfig(),
    });
    expect(calls[0]!.opts?.method).toBe("GET");
  });
});
