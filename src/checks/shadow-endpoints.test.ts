import { describe, expect, it } from "vitest";
import { shadowEndpoints } from "./shadow-endpoints.js";
import { fakeHttp, makeConfig, makeEndpoint, resp } from "../../test/helpers.js";

describe("shadow-endpoints", () => {
  it("fails on an undocumented path that responds 2xx", async () => {
    const { client } = fakeHttp((path) =>
      resp({ status: path === "/debug" ? 200 : 404 }),
    );
    const findings = await shadowEndpoints.run({
      endpoints: [makeEndpoint({ path: "/users" })],
      http: client,
      config: makeConfig(),
    });
    const debug = findings.find((f) => f.endpoint === "GET /debug");
    expect(debug?.severity).toBe("fail");
    expect(debug?.owaspRef).toBe("API9:2023");
  });

  it("warns on an undocumented path that exists but is protected", async () => {
    const { client } = fakeHttp((path) =>
      resp({ status: path === "/actuator/env" ? 401 : 404 }),
    );
    const findings = await shadowEndpoints.run({
      endpoints: [makeEndpoint({ path: "/users" })],
      http: client,
      config: makeConfig(),
    });
    expect(
      findings.find((f) => f.endpoint === "GET /actuator/env")?.severity,
    ).toBe("warn");
  });

  it("does not probe paths already in the spec", async () => {
    const { client, calls } = fakeHttp(() => resp({ status: 200 }));
    await shadowEndpoints.run({
      endpoints: [makeEndpoint({ path: "/health" })],
      http: client,
      config: makeConfig(),
    });
    expect(calls.some((c) => c.path === "/health")).toBe(false);
  });

  it("passes when nothing undocumented responds", async () => {
    const { client } = fakeHttp(() => resp({ status: 404 }));
    const findings = await shadowEndpoints.run({
      endpoints: [makeEndpoint({ path: "/users" })],
      http: client,
      config: makeConfig(),
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe("pass");
  });

  it("treats connection errors as absent", async () => {
    const { client } = fakeHttp(() => {
      throw new Error("ECONNREFUSED");
    });
    const findings = await shadowEndpoints.run({
      endpoints: [makeEndpoint({ path: "/users" })],
      http: client,
      config: makeConfig(),
    });
    expect(findings[0]!.severity).toBe("pass");
  });
});
