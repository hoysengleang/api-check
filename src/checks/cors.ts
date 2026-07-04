import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "cors";
const OWASP = "API8:2023";

/** A throwaway origin the target has no legitimate reason to trust. */
const PROBE_ORIGIN = "https://apicheck-cors-probe.invalid";

/**
 * API8:2023 — Security Misconfiguration (CORS).
 *
 * Sends one GET with an arbitrary `Origin` and inspects the CORS response
 * headers. Reflecting an untrusted origin — especially with credentials — lets
 * any site read authenticated responses. A single safe read; no state changed.
 */
export const cors: Check = {
  name: NAME,
  description:
    "Sends an arbitrary Origin and flags reflective or wildcard CORS (worst with credentials).",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http } = ctx;
    if (endpoint.method !== "GET") return [];

    const label = endpointLabel(endpoint);
    const res = await http.request(concretePath(endpoint), {
      method: "GET",
      token: "none",
      headers: { origin: PROBE_ORIGIN },
    });

    const acao = res.headers["access-control-allow-origin"];
    const credentials =
      (res.headers["access-control-allow-credentials"] ?? "").toLowerCase() ===
      "true";

    const reflects = acao === PROBE_ORIGIN;
    const wildcard = acao === "*";

    if (reflects && credentials) {
      return [
        finding(
          label,
          "fail",
          "reflects an arbitrary Origin AND allows credentials — any site can read authenticated responses",
        ),
      ];
    }
    if (reflects) {
      return [
        finding(
          label,
          "warn",
          "reflects an arbitrary Origin in Access-Control-Allow-Origin — restrict to an allowlist",
        ),
      ];
    }
    if (wildcard) {
      return [
        finding(
          label,
          "warn",
          "wildcard CORS (Access-Control-Allow-Origin: *) — fine for public data, risky for anything authenticated",
        ),
      ];
    }

    return [finding(label, "pass", "CORS does not reflect an arbitrary Origin")];
  },
};

function finding(
  endpoint: string,
  severity: Finding["severity"],
  message: string,
): Finding {
  return { check: NAME, endpoint, severity, message, owaspRef: OWASP };
}
