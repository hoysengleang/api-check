import { afterEach, describe, expect, it, vi } from "vitest";
import type { Finding } from "../checks/types.js";
import { buildJsonReport, summarizeFindings } from "./json.js";
import { reportTerminal } from "./terminal.js";
import { decideExitCode } from "../exit-code.js";

const findings: Finding[] = [
  { check: "security-headers", endpoint: "GET /a", severity: "warn", message: "m" },
  { check: "missing-auth", endpoint: "GET /b", severity: "fail", message: "m" },
  { check: "idor", endpoint: "GET /b", severity: "pass", message: "m" },
];

describe("summarizeFindings", () => {
  it("counts severities and distinct endpoints", () => {
    const s = summarizeFindings(findings);
    expect(s).toEqual({ endpoints: 2, pass: 1, warn: 1, fail: 1 });
  });

  it("buildJsonReport wraps summary + findings", () => {
    const report = buildJsonReport(findings);
    expect(report.summary.fail).toBe(1);
    expect(report.findings).toHaveLength(3);
  });
});

describe("decideExitCode", () => {
  it("returns 1 when a fail exists and failOn=fail", () => {
    expect(decideExitCode(findings, "fail")).toBe(1);
  });

  it("returns 0 when only warns exist and failOn=fail", () => {
    const warnsOnly: Finding[] = [
      { check: "c", endpoint: "GET /a", severity: "warn", message: "m" },
    ];
    expect(decideExitCode(warnsOnly, "fail")).toBe(0);
  });

  it("returns 1 when a warn exists and failOn=warn", () => {
    const warnsOnly: Finding[] = [
      { check: "c", endpoint: "GET /a", severity: "warn", message: "m" },
    ];
    expect(decideExitCode(warnsOnly, "warn")).toBe(1);
  });

  it("returns 0 on a clean run", () => {
    const passes: Finding[] = [
      { check: "c", endpoint: "GET /a", severity: "pass", message: "m" },
    ];
    expect(decideExitCode(passes, "warn")).toBe(0);
  });
});

describe("reportTerminal", () => {
  afterEach(() => vi.restoreAllMocks());

  it("hides passes by default and always prints a summary", () => {
    const out: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      out.push(String(chunk));
      return true;
    });
    reportTerminal(findings, false);
    const text = out.join("");
    expect(text).not.toContain("[idor]"); // pass hidden
    expect(text).toContain("[missing-auth]"); // fail shown
    expect(text).toContain("2 endpoints · 1 fail · 1 warn · 1 pass");
  });

  it("shows passes when requested", () => {
    const out: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      out.push(String(chunk));
      return true;
    });
    reportTerminal(findings, true);
    expect(out.join("")).toContain("[idor]");
  });
});
