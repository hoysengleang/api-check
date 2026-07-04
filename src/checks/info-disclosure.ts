import type { Check, Finding } from "./types.js";
import { concretePath, endpointLabel } from "./types.js";

const NAME = "info-disclosure";
const OWASP = "API8:2023";

/** Headers that reveal the server stack / version. */
const DISCLOSING_HEADERS = [
  "x-powered-by",
  "x-aspnet-version",
  "x-aspnetmvc-version",
  "x-runtime",
];

/** Signatures of a leaked stack trace / internal error detail in a body. */
const STACK_TRACE_SIGNATURES: RegExp[] = [
  /Traceback \(most recent call last\)/,
  /\n\s*at\s+.+:\d+:\d+/, // node/js stack frame ("at fn (/file.js:42:10)")
  /\bat [\w.$]+\([\w.]+\.java:\d+\)/, // java stack frame
  /System\.[A-Za-z.]+Exception/, // .NET
  /org\.springframework\./,
  /(SQLSTATE|SQL syntax|ORA-\d{5}|PSQLException|SQLException)/,
  /Exception in thread/,
];

/**
 * API8:2023 — Security Misconfiguration (information disclosure).
 *
 * Flags server/version-leaking headers and stack-trace signatures in the
 * response body. A single safe read; observational only.
 */
export const infoDisclosure: Check = {
  name: NAME,
  description:
    "Flags server/version-revealing headers and stack traces leaked in responses.",

  async run(ctx): Promise<Finding[]> {
    const { endpoint, http } = ctx;
    if (endpoint.method !== "GET") return [];

    const label = endpointLabel(endpoint);
    const res = await http.request(concretePath(endpoint), {
      method: "GET",
      token: "none",
    });

    const issues: string[] = [];

    for (const name of DISCLOSING_HEADERS) {
      const value = res.headers[name];
      if (value) issues.push(`${name}: ${value}`);
    }

    // A Server header that carries a version (contains a digit) is a leak.
    const server = res.headers["server"];
    if (server && /\d/.test(server)) {
      issues.push(`server: ${server}`);
    }

    if (STACK_TRACE_SIGNATURES.some((re) => re.test(res.bodyText))) {
      issues.push("stack trace / internal error detail in response body");
    }

    if (issues.length === 0) {
      return [
        {
          check: NAME,
          endpoint: label,
          severity: "pass",
          message: "no server/version headers or stack traces disclosed",
          owaspRef: OWASP,
        },
      ];
    }

    return [
      {
        check: NAME,
        endpoint: label,
        severity: "warn",
        message: `information disclosure — ${issues.join("; ")}`,
        owaspRef: OWASP,
      },
    ];
  },
};
