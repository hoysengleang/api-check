import { isSafeMethod } from "../types.js";
import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "missing-auth";

/**
 * API2/API5:2023 — Broken Authentication / Broken Function-Level Authorization.
 *
 * For endpoints the spec marks as requiring auth, send a safe read with NO
 * credentials and interpret the status. Only ever a safe read; never a body.
 */
export const missingAuth: Check = {
  name: NAME,
  description:
    "Requests auth-required endpoints with no credentials and flags any that return data (2xx) unauthenticated.",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http } = ctx;
    if (!endpoint.requiresAuth) return []; // does not apply

    const label = endpointLabel(endpoint);
    const owasp = /(auth|login|token|oauth|session)/i.test(endpoint.path)
      ? "API2:2023"
      : "API5:2023";

    // Send a safe read only. If the declared method isn't safe, probe with GET.
    const method = isSafeMethod(endpoint.method) ? endpoint.method : "GET";
    const res = await http.request(concretePath(endpoint), {
      method,
      token: "none",
    });
    const status = res.status;

    if (status >= 200 && status < 300) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "fail",
          message: `returned ${status} with no Authorization header — endpoint should require auth`,
          owaspRef: owasp,
        },
      ];
    }

    if (status === 401 || status === 403) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "pass",
          message: `correctly rejected unauthenticated request (${status})`,
          owaspRef: owasp,
        },
      ];
    }

    return [
      {
        check: NAME,
        endpoint: label,
        severity: "warn",
        message: `inconclusive — got ${status} without auth`,
        owaspRef: owasp,
      },
    ];
  },
};
