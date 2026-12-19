import type { Endpoint } from "./types.js";
import type { HttpClient } from "./http/client.js";
import type { ScanConfig } from "./config.js";
import { endpointLabel, type Finding } from "./checks/types.js";
import { selectChecks } from "./select-checks.js";

/**
 * Run every selected check against every endpoint, then every scan-level check
 * once over the whole set, and collect the findings. A check throwing (a genuine
 * operational failure) is caught and downgraded to a `warn` so one bad check
 * never aborts the scan.
 */
export async function runChecks(
  endpoints: readonly Endpoint[],
  http: HttpClient,
  config: ScanConfig,
): Promise<Finding[]> {
  const { checks, scanChecks } = selectChecks(config);
  const findings: Finding[] = [];

  for (const endpoint of endpoints) {
    for (const check of checks) {
      try {
        const results = await check.run({ endpoint, http, config });
        findings.push(...results);
      } catch (err) {
        findings.push({
          check: check.name,
          endpoint: endpointLabel(endpoint),
          severity: "warn",
          message: `check errored: ${errMessage(err)}`,
        });
      }
    }
  }

  for (const check of scanChecks) {
    try {
      const results = await check.run({ endpoints, http, config });
      findings.push(...results);
    } catch (err) {
      findings.push({
        check: check.name,
        endpoint: "(scan)",
        severity: "warn",
        message: `check errored: ${errMessage(err)}`,
      });
    }
  }

  return findings;
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
