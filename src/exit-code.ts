import type { Finding, Severity } from "./checks/types.js";

/**
 * Exit `1` if any finding meets or exceeds the `failOn` severity, else `0`.
 * This is what makes apicheck a real CI gate.
 */
export function decideExitCode(
  findings: Finding[],
  failOn: "fail" | "warn",
): number {
  const triggers: readonly Severity[] =
    failOn === "warn" ? ["warn", "fail"] : ["fail"];
  const hit = findings.some((f) => triggers.includes(f.severity));
  return hit ? 1 : 0;
}
