import type { HttpResponse } from "../http/client.js";
import { hasIdentity } from "../identity.js";
import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "rate-limit";
const OWASP = "API4:2023";
const HARD_CAP = 100;

/**
 * API4:2023 — Unrestricted Resource Consumption.
 *
 * The one check that deliberately bursts — and it stays bounded and safe. It
 * only ever targets a safe idempotent GET, sends a fixed, hard-capped number of
 * requests (bounded further by the client's concurrency + pacing), and watches
 * for any throttling signal. It never escalates the burst to "prove" absence.
 */
export const rateLimit: Check = {
  name: NAME,
  description:
    "Sends a bounded burst of GETs to a safe endpoint and reports whether any rate limiting appears.",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http, config } = ctx;

    // Only burst safe, idempotent GETs. Never point this at a mutating endpoint.
    if (endpoint.method !== "GET") return [];

    const label = endpointLabel(endpoint);
    const n = Math.min(config.rateLimitBurst, HARD_CAP);
    // Use identity A if available so auth-required endpoints return real 2xx.
    const token = hasIdentity(config, "a") ? "a" : "none";
    const path = concretePath(endpoint);

    // A genuine burst: skip per-host pacing (still bounded by the concurrency
    // cap and the hard cap) so a real rate limit actually gets exercised.
    const responses = await Promise.all(
      Array.from({ length: n }, () =>
        http.request(path, { method: "GET", token, burst: true }),
      ),
    );

    const throttled = responses.some(
      (r) => r.status === 429 || hasRateLimitHeaders(r.headers),
    );
    if (throttled) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "pass",
          message: `rate limiting observed within ${n} requests`,
          owaspRef: OWASP,
        },
      ];
    }

    const allAccepted = responses.every(
      (r) => r.status >= 200 && r.status < 300,
    );
    if (allAccepted) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "fail",
          message: `no rate limit — ${n} requests all accepted (2xx) with no throttling signal`,
          owaspRef: OWASP,
        },
      ];
    }

    return [
      {
        check: NAME,
        endpoint: label,
        severity: "warn",
        message: `ambiguous — ${n} requests returned mixed statuses (${summarizeStatuses(responses)}) with no clear rate-limit signal`,
        owaspRef: OWASP,
      },
    ];
  },
};

function hasRateLimitHeaders(headers: Record<string, string>): boolean {
  if (headers["retry-after"]) return true;
  for (const key of Object.keys(headers)) {
    if (key.startsWith("ratelimit-") || key.startsWith("x-ratelimit-")) {
      return true;
    }
  }
  return false;
}

function summarizeStatuses(responses: HttpResponse[]): string {
  const counts = new Map<number, number>();
  for (const r of responses) {
    counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([status, count]) => `${status}×${count}`)
    .join(", ");
}
