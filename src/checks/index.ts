import type { Check } from "./types.js";
import { securityHeaders } from "./security-headers.js";
import { missingAuth } from "./missing-auth.js";
import { rateLimit } from "./rate-limit.js";
import { idor } from "./idor.js";
import { excessiveData } from "./excessive-data.js";
import { cors } from "./cors.js";
import { cookieFlags } from "./cookie-flags.js";
import { infoDisclosure } from "./info-disclosure.js";
import { bfla } from "./bfla.js";

/**
 * The registry: the ordered list of every per-endpoint check the runner
 * executes. Adding a check means appending one line here plus one new file —
 * never editing an existing check. Scan-level checks live in `scan-index.ts`.
 */
export const checks: readonly Check[] = [
  securityHeaders,
  missingAuth,
  rateLimit,
  idor,
  excessiveData,
  cors,
  cookieFlags,
  infoDisclosure,
  bfla,
];
