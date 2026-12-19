import { hasIdentity } from "../identity.js";
import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "excessive-data";
const OWASP = "API3:2023";

/** Field names that should essentially never appear in an API response. */
const HIGH_RISK = new Set([
  "password",
  "passwordhash",
  "pwd",
  "passwd",
  "ssn",
  "socialsecurity",
  "socialsecuritynumber",
  "secret",
  "clientsecret",
  "privatekey",
  "creditcard",
  "cardnumber",
  "cvv",
  "cvc",
]);

/** Sensitive-ish names that are sometimes legitimate — flag as a warning. */
const MEDIUM_RISK = new Set([
  "token",
  "apikey",
  "accesstoken",
  "refreshtoken",
  "sessionid",
  "authorization",
]);

const MAX_NODES = 5000;

/**
 * API3:2023 — Broken Object Property Level Authorization (excessive data
 * exposure). Reads one response and flags sensitive property names leaking in
 * the body. Purely observational — a single safe GET, nothing persisted.
 */
export const excessiveData: Check = {
  name: NAME,
  description:
    "Inspects a response body for sensitive fields (password, secret, token, …) that shouldn't be exposed.",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http, config } = ctx;
    if (endpoint.method !== "GET") return []; // safe reads only

    const label = endpointLabel(endpoint);
    const token = hasIdentity(config, "a") ? "a" : "none";
    const res = await http.request(concretePath(endpoint), {
      method: "GET",
      token,
    });
    if (res.status < 200 || res.status >= 300) return []; // no data to inspect

    let data: unknown;
    try {
      data = JSON.parse(res.bodyText);
    } catch {
      return []; // not JSON — nothing to inspect
    }

    const keys = collectKeys(data);
    const high = [...HIGH_RISK].filter((k) => keys.has(k));
    const medium = [...MEDIUM_RISK].filter((k) => keys.has(k));

    if (high.length > 0) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "fail",
          message: `response exposes sensitive field(s): ${high.join(", ")}`,
          owaspRef: OWASP,
        },
      ];
    }
    if (medium.length > 0) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "warn",
          message: `response includes possibly-sensitive field(s): ${medium.join(", ")} — confirm they belong in the payload`,
          owaspRef: OWASP,
        },
      ];
    }

    return [
      {
        check: NAME,
        endpoint: label,
        severity: "pass",
        message: "no obviously-sensitive fields in the response body",
        owaspRef: OWASP,
      },
    ];
  },
};

/** Collect every object key (normalized) up to a bounded node budget. */
function collectKeys(root: unknown): Set<string> {
  const keys = new Set<string>();
  const stack: unknown[] = [root];
  let budget = MAX_NODES;

  while (stack.length > 0 && budget-- > 0) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      for (const item of node) stack.push(item);
    } else if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        keys.add(normalizeKey(key));
        stack.push(value);
      }
    }
  }
  return keys;
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_\-\s]/g, "");
}
