import { hasIdentity } from "../identity.js";
import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "cookie-flags";
const OWASP = "API8:2023";

/**
 * API8:2023 — Security Misconfiguration (cookie hardening).
 *
 * Inspects any `Set-Cookie` on the response for the `Secure`, `HttpOnly`, and
 * `SameSite` attributes. Only applies when the endpoint actually sets a cookie.
 */
export const cookieFlags: Check = {
  name: NAME,
  description:
    "Checks Set-Cookie for the Secure, HttpOnly, and SameSite hardening attributes.",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http, config } = ctx;
    if (endpoint.method !== "GET") return [];

    const label = endpointLabel(endpoint);
    const token = hasIdentity(config, "a") ? "a" : "none";
    const res = await http.request(concretePath(endpoint), {
      method: "GET",
      token,
    });
    if (res.setCookies.length === 0) return []; // no cookie set — not applicable

    const problems = new Set<string>();
    for (const cookie of res.setCookies) {
      const name = cookieName(cookie);
      for (const missing of missingFlags(cookie)) {
        problems.add(`${name}: missing ${missing}`);
      }
    }

    if (problems.size === 0) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "pass",
          message: "cookies set Secure, HttpOnly, and SameSite",
          owaspRef: OWASP,
        },
      ];
    }

    return [
      {
        check: NAME,
        endpoint: label,
        severity: "warn",
        message: `insecure cookie flags — ${[...problems].join("; ")}`,
        owaspRef: OWASP,
      },
    ];
  },
};

function cookieName(cookie: string): string {
  const eq = cookie.indexOf("=");
  return eq > 0 ? cookie.slice(0, eq).trim() : cookie.trim();
}

function missingFlags(cookie: string): string[] {
  const lower = cookie.toLowerCase();
  const missing: string[] = [];
  if (!/;\s*secure/.test(lower)) missing.push("Secure");
  if (!/;\s*httponly/.test(lower)) missing.push("HttpOnly");
  if (!/;\s*samesite=/.test(lower)) missing.push("SameSite");
  return missing;
}
