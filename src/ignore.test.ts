import { describe, expect, it } from "vitest";
import { applyIgnores, parseIgnoreFileText } from "./ignore.js";
import type { Finding } from "./checks/types.js";

const findings: Finding[] = [
  { check: "rate-limit", endpoint: "GET /a", severity: "fail", message: "m" },
  { check: "rate-limit", endpoint: "GET /b", severity: "fail", message: "m" },
  { check: "idor", endpoint: "GET /legacy", severity: "fail", message: "m" },
  { check: "security-headers", endpoint: "GET /legacy", severity: "warn", message: "m" },
];

describe("parseIgnoreFileText", () => {
  it("strips comments and blank lines", () => {
    const text = ["# a comment", "", "rate-limit:*", "  ", "*:GET /legacy"].join(
      "\n",
    );
    expect(parseIgnoreFileText(text)).toEqual(["rate-limit:*", "*:GET /legacy"]);
  });
});

describe("applyIgnores", () => {
  it("keeps everything with no rules", () => {
    const { kept, suppressed } = applyIgnores(findings, []);
    expect(kept).toHaveLength(4);
    expect(suppressed).toHaveLength(0);
  });

  it("suppresses a whole check with check:*", () => {
    const { kept, suppressed } = applyIgnores(findings, ["rate-limit:*"]);
    expect(suppressed).toHaveLength(2);
    expect(kept.every((f) => f.check !== "rate-limit")).toBe(true);
  });

  it("suppresses by endpoint with *:endpoint", () => {
    const { kept } = applyIgnores(findings, ["*:GET /legacy"]);
    expect(kept.every((f) => f.endpoint !== "GET /legacy")).toBe(true);
    expect(kept).toHaveLength(2);
  });

  it("treats a bare rule as check:*", () => {
    const { suppressed } = applyIgnores(findings, ["idor"]);
    expect(suppressed).toHaveLength(1);
    expect(suppressed[0]!.check).toBe("idor");
  });

  it("matches a specific check + endpoint", () => {
    const { suppressed } = applyIgnores(findings, ["rate-limit:GET /a"]);
    expect(suppressed).toHaveLength(1);
    expect(suppressed[0]!.endpoint).toBe("GET /a");
  });
});
