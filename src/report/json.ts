import type { Finding, Severity } from "../checks/types.js";

export interface ReportSummary {
  endpoints: number;
  pass: number;
  warn: number;
  fail: number;
}

export interface JsonReport {
  summary: ReportSummary;
  findings: Finding[];
}

/** Compute stable counts used by both the JSON and terminal reporters. */
export function summarizeFindings(findings: Finding[]): ReportSummary {
  const counts: Record<Severity, number> = { pass: 0, warn: 0, fail: 0 };
  const endpoints = new Set<string>();
  for (const f of findings) {
    counts[f.severity] += 1;
    endpoints.add(f.endpoint);
  }
  return {
    endpoints: endpoints.size,
    pass: counts.pass,
    warn: counts.warn,
    fail: counts.fail,
  };
}

export function buildJsonReport(findings: Finding[]): JsonReport {
  return { summary: summarizeFindings(findings), findings };
}

/**
 * Emit machine-readable JSON to stdout for CI. Nothing else goes to stdout in
 * JSON mode, so the output is always a single valid JSON document.
 */
export function reportJson(findings: Finding[]): void {
  process.stdout.write(JSON.stringify(buildJsonReport(findings), null, 2) + "\n");
}
