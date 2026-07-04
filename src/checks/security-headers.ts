import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "security-headers";
const OWASP = "API8:2023";

/** Paths that warrant stricter caching (auth/admin/user/account/etc.). */
const SENSITIVE_PATH =
  /(auth|admin|login|logout|token|account|password|session|secret|\/users?\b|\/me\b)/i;

/**
 * API8:2023 — Security Misconfiguration.
 *
 * GET the endpoint (no auth) and inspect response headers for baseline
 * protections. A missing header is a `warn`, never a `fail` — a missing header
 * is a hygiene gap, not a proven breach.
 */
export const securityHeaders: Check = {
  name: NAME,
  description:
    "Inspects responses for baseline security headers (HSTS, nosniff, frame protection, cache-control on sensitive routes).",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http, config } = ctx;
    const label = endpointLabel(endpoint);

    const res = await http.request(concretePath(endpoint), {
      method: "GET",
      token: "none",
    });
    const h = res.headers;
    const missing: string[] = [];

    if (config.baseUrl.startsWith("https:") && !h["strict-transport-security"]) {
      missing.push("HSTS");
    }

    if ((h["x-content-type-options"] ?? "").toLowerCase() !== "nosniff") {
      missing.push("X-Content-Type-Options: nosniff");
    }

    const csp = h["content-security-policy"] ?? "";
    const hasFrameProtection =
      Boolean(h["x-frame-options"]) || /frame-ancestors/i.test(csp);
    if (!hasFrameProtection) {
      missing.push("X-Frame-Options or CSP frame-ancestors");
    }

    if (SENSITIVE_PATH.test(endpoint.path)) {
      const cc = (h["cache-control"] ?? "").toLowerCase();
      const isRestrictive =
        cc.includes("no-store") ||
        cc.includes("no-cache") ||
        cc.includes("private");
      if (!isRestrictive) {
        missing.push("Cache-Control: no-store (sensitive route)");
      }
    }

    if (missing.length === 0) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "pass",
          message: "all expected security headers present",
          owaspRef: OWASP,
        },
      ];
    }

    return [
      {
        check: NAME,
        endpoint: label,
        severity: "warn",
        message: `missing security headers: ${missing.join(", ")}`,
        owaspRef: OWASP,
      },
    ];
  },
};
