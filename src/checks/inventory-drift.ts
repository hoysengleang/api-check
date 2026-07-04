import type { Endpoint } from "../types.js";
import type { Finding, ScanCheck } from "./types.js";
import { endpointLabel } from "./types.js";

const NAME = "inventory-drift";
const OWASP = "API9:2023";

/**
 * API9:2023 — Improper Inventory Management.
 *
 * Spec-only hygiene: flags deprecated-but-still-published operations and the
 * presence of multiple live API versions (a common source of forgotten, un-
 * patched surface). Makes no requests.
 */
export const inventoryDrift: ScanCheck = {
  name: NAME,
  description:
    "Flags deprecated-but-published operations and multiple live API versions in the spec.",

  run(ctx): Promise<Finding[]> {
    const { endpoints } = ctx;
    const findings: Finding[] = [];

    for (const endpoint of endpoints) {
      if (endpoint.deprecated) {
        findings.push(
          finding(
            endpointLabel(endpoint),
            "warn",
            "operation is marked deprecated but still published — confirm a retirement plan",
          ),
        );
      }
    }

    const versions = collectVersions(endpoints);
    if (versions.length > 1) {
      findings.push(
        finding(
          "(inventory)",
          "warn",
          `multiple API versions published (${versions.join(", ")}) — ensure older versions are deprecated and retired`,
        ),
      );
    }

    if (findings.length === 0) {
      return Promise.resolve([
        finding(
          "(inventory)",
          "pass",
          "no deprecated endpoints or version sprawl in the spec",
        ),
      ]);
    }
    return Promise.resolve(findings);
  },
};

/** Distinct `/vN` version prefixes across all documented paths, sorted. */
function collectVersions(endpoints: readonly Endpoint[]): string[] {
  const versions = new Set<string>();
  for (const endpoint of endpoints) {
    const match = /^\/(v\d+)\b/i.exec(endpoint.path);
    if (match?.[1]) versions.add(match[1].toLowerCase());
  }
  return [...versions].sort();
}

function finding(
  endpoint: string,
  severity: Finding["severity"],
  message: string,
): Finding {
  return { check: NAME, endpoint, severity, message, owaspRef: OWASP };
}
