import { isPathAllowed } from "../filter.js";
import type { Finding, ScanCheck } from "./types.js";

const NAME = "shadow-endpoints";
const OWASP = "API9:2023";

/**
 * A small, curated list of commonly-exposed operational / debug / doc paths.
 * This is intentionally NOT a fuzzing wordlist — it's a bounded probe for
 * well-known undocumented endpoints, so it stays non-destructive and non-DoS.
 */
const COMMON_PATHS: readonly string[] = [
  "/health",
  "/healthz",
  "/status",
  "/metrics",
  "/debug",
  "/actuator",
  "/actuator/health",
  "/actuator/env",
  "/info",
  "/version",
  "/trace",
  "/heapdump",
  "/console",
  "/admin",
  "/internal",
  "/swagger",
  "/swagger-ui",
  "/swagger.json",
  "/openapi.json",
  "/api-docs",
  "/graphql",
  "/.env",
  "/.git/config",
];

/**
 * API9:2023 — Improper Inventory Management.
 *
 * Probes the curated list for paths NOT in the spec and reports any that
 * respond — these are the endpoints attackers find that you forgot to document
 * or decommission. Each probe is a single safe GET.
 */
export const shadowEndpoints: ScanCheck = {
  name: NAME,
  description:
    "Probes a curated list of common operational/debug/doc paths for undocumented endpoints that respond.",

  async run(ctx): Promise<Finding[]> {
    const { endpoints, http, config } = ctx;
    const known = new Set(endpoints.map((e) => e.path));
    // Don't probe paths the user documented or explicitly excluded.
    const candidates = COMMON_PATHS.filter(
      (p) =>
        !known.has(p) && isPathAllowed(p, config.include, config.exclude),
    );

    const findings: Finding[] = [];
    for (const path of candidates) {
      let status: number;
      try {
        const res = await http.request(path, { token: "none" });
        status = res.status;
      } catch {
        continue; // unreachable / connection error — treat as absent
      }

      const label = `GET ${path}`;
      if (status >= 200 && status < 300) {
        findings.push(
          finding(
            label,
            "fail",
            `undocumented endpoint responds ${status} — not in the spec`,
          ),
        );
      } else if (status === 401 || status === 403 || status === 405) {
        findings.push(
          finding(
            label,
            "warn",
            `undocumented endpoint exists (${status}) — not in the spec`,
          ),
        );
      }
    }

    if (findings.length === 0) {
      return [
        finding(
          "(inventory)",
          "pass",
          "no undocumented endpoints responded from the probe list",
        ),
      ];
    }
    return findings;
  },
};

function finding(
  endpoint: string,
  severity: Finding["severity"],
  message: string,
): Finding {
  return { check: NAME, endpoint, severity, message, owaspRef: OWASP };
}
