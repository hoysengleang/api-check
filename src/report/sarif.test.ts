import { describe, expect, it } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import type { Finding } from "../checks/types.js";
import { buildSarifReport } from "./sarif.js";

const findings: Finding[] = [
  {
    check: "missing-auth",
    endpoint: "GET /users",
    severity: "fail",
    message: "returned 200 with no Authorization header",
    owaspRef: "API5:2023",
  },
  {
    check: "security-headers",
    endpoint: "GET /users",
    severity: "warn",
    message: "missing security headers: HSTS",
    owaspRef: "API8:2023",
  },
  {
    check: "rate-limit",
    endpoint: "GET /health",
    severity: "pass",
    message: "rate limiting observed",
    owaspRef: "API4:2023",
  },
];

describe("buildSarifReport", () => {
  const report = buildSarifReport(findings);

  it("produces a SARIF 2.1.0 log with the apicheck driver", () => {
    expect(report.version).toBe("2.1.0");
    expect(report.$schema).toContain("sarif");
    expect(report.runs).toHaveLength(1);
    expect(report.runs[0]!.tool.driver.name).toBe("apicheck");
    expect(report.runs[0]!.tool.driver.version).toBe(pkg.version);
  });

  it("registers a rule per check in the registry", () => {
    const ruleIds = report.runs[0]!.tool.driver.rules.map((r) => r.id);
    expect(ruleIds).toContain("security-headers");
    expect(ruleIds).toContain("missing-auth");
    expect(ruleIds).toContain("rate-limit");
    expect(ruleIds).toContain("idor");
  });

  it("emits results only for problems (fail/warn), not passes", () => {
    const results = report.runs[0]!.results;
    expect(results).toHaveLength(2);
    expect(results.every((r) => r.level !== "note")).toBe(true);
  });

  it("maps severities to SARIF levels and anchors a logical location", () => {
    const results = report.runs[0]!.results;
    const fail = results.find((r) => r.ruleId === "missing-auth")!;
    const warn = results.find((r) => r.ruleId === "security-headers")!;
    expect(fail.level).toBe("error");
    expect(warn.level).toBe("warning");
    expect(fail.locations[0]!.logicalLocations[0]!.fullyQualifiedName).toBe(
      "GET /users",
    );
    expect(fail.properties["owaspRef"]).toBe("API5:2023");
  });
});
