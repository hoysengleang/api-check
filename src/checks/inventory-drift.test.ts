import { describe, expect, it } from "vitest";
import { inventoryDrift } from "./inventory-drift.js";
import { fakeHttp, makeConfig, makeEndpoint, resp } from "../../test/helpers.js";

const ctx = (endpoints: ReturnType<typeof makeEndpoint>[]) => ({
  endpoints,
  http: fakeHttp(() => resp()).client,
  config: makeConfig(),
});

describe("inventory-drift", () => {
  it("warns on a deprecated-but-published operation", async () => {
    const findings = await inventoryDrift.run(
      ctx([makeEndpoint({ path: "/legacy", deprecated: true })]),
    );
    expect(findings[0]!.severity).toBe("warn");
    expect(findings[0]!.message).toContain("deprecated");
  });

  it("warns on multiple live API versions", async () => {
    const findings = await inventoryDrift.run(
      ctx([
        makeEndpoint({ path: "/v1/ping" }),
        makeEndpoint({ path: "/v2/ping" }),
      ]),
    );
    const sprawl = findings.find((f) => f.message.includes("multiple API"));
    expect(sprawl?.severity).toBe("warn");
    expect(sprawl?.message).toContain("v1");
    expect(sprawl?.message).toContain("v2");
  });

  it("passes a clean, single-version spec", async () => {
    const findings = await inventoryDrift.run(
      ctx([makeEndpoint({ path: "/v1/ping" }), makeEndpoint({ path: "/health" })]),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe("pass");
  });

  it("makes no HTTP requests", async () => {
    const http = fakeHttp(() => resp());
    await inventoryDrift.run({
      endpoints: [makeEndpoint({ path: "/legacy", deprecated: true })],
      http: http.client,
      config: makeConfig(),
    });
    expect(http.calls).toHaveLength(0);
  });
});
