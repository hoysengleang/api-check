import { hasIdentity } from "../identity.js";
import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "bfla";
const OWASP = "API5:2023";

/** Paths that look like privileged / administrative functions. */
const PRIVILEGED_PATH =
  /(\/admin|\/internal|\/manage|\/console|\/debug|\/actuator|\/superuser|\/root)\b/i;

/**
 * API5:2023 — Broken Function Level Authorization.
 *
 * Distinct from missing-auth: this tests authenticated-but-unauthorized access.
 * It sends a privileged-looking endpoint the *second* identity (token B, assumed
 * lower-privilege) and flags success. Needs token B and only ever a safe read.
 *
 * Assumption: token B is less privileged than token A. If both are admins this
 * can false-positive — hence it targets only privileged-looking paths and says
 * so in the message.
 */
export const bfla: Check = {
  name: NAME,
  description:
    "Requests privileged-looking endpoints as the lower-privilege identity (token B) and flags authorized access.",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http, config } = ctx;
    if (!hasIdentity(config, "b")) return []; // needs a second identity
    if (endpoint.method !== "GET") return []; // safe reads only
    if (!endpoint.requiresAuth) return []; // that's missing-auth's job
    if (!PRIVILEGED_PATH.test(endpoint.path)) return [];

    const label = endpointLabel(endpoint);
    const res = await http.request(concretePath(endpoint), {
      method: "GET",
      token: "b",
    });
    const status = res.status;

    if (status >= 200 && status < 300) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "fail",
          message: `lower-privilege identity (token B) got ${status} on a privileged endpoint — broken function level authorization`,
          owaspRef: OWASP,
        },
      ];
    }

    if (status === 401 || status === 403) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "pass",
          message: `token B correctly denied (${status}) on the privileged endpoint`,
          owaspRef: OWASP,
        },
      ];
    }

    return [
      {
        check: NAME,
        endpoint: label,
        severity: "warn",
        message: `inconclusive — token B got ${status} on the privileged endpoint`,
        owaspRef: OWASP,
      },
    ];
  },
};
