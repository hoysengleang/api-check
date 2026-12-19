import type { ScanConfig } from "./config.js";
import type { Check, ScanCheck } from "./checks/types.js";
import { checks } from "./checks/index.js";
import { scanChecks } from "./checks/scan-index.js";

/**
 * Apply `only` / `skip` to both registries; `skip` wins. Throws on an unknown
 * name or an empty selection, so a typo can't turn a CI gate into a silent pass.
 */
export function selectChecks({ only, skip }: Pick<ScanConfig, "only" | "skip">): {
  checks: Check[];
  scanChecks: ScanCheck[];
} {
  const valid = [...checks, ...scanChecks].map((c) => c.name);
  const unknown = [...new Set([...only, ...skip])].filter((n) => !valid.includes(n));
  if (unknown.length > 0) {
    const listed = unknown.map((n) => `"${n}"`).join(", ");
    throw new Error(`Unknown check ${listed} in only/skip. Valid checks: ${valid.join(", ")}`);
  }

  const isSelected = ({ name }: { name: string }): boolean =>
    (only.length === 0 || only.includes(name)) && !skip.includes(name);
  const selected = {
    checks: checks.filter(isSelected),
    scanChecks: scanChecks.filter(isSelected),
  };
  if (selected.checks.length + selected.scanChecks.length === 0) {
    throw new Error("The only/skip selection leaves no checks to run");
  }
  return selected;
}
