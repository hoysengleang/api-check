import type { Endpoint } from "../types.js";
import type { HttpClient } from "../http/client.js";
import type { ScanConfig } from "../config.js";

export type Severity = "pass" | "warn" | "fail";

/** A single result from a check. Findings never carry harvested data. */
export interface Finding {
  check: string; // "security-headers"
  endpoint: string; // "GET /users/{id}"
  severity: Severity;
  message: string;
  owaspRef?: string; // "API8:2023"
}

/** Everything a check is allowed to touch. No globals, no direct I/O. */
export interface CheckContext {
  endpoint: Endpoint;
  http: HttpClient;
  config: ScanConfig;
}

/**
 * The one contract everything hangs off. Adding a check is writing one new file
 * and registering it — never editing an existing check.
 *
 * Rules (see references/checks.md and references/safety.md):
 * - Pure with respect to the outside world except HTTP via `ctx.http`.
 * - Always returns `Finding[]`; emit `pass` when nothing is wrong. Return `[]`
 *   only when the check does not apply to this endpoint.
 * - Never throw for an expected negative result; throw only on genuine
 *   operational failure and let the runner catch it.
 * - Declares its OWASP ref on findings.
 * - Non-destructive: sends only safe reads in v1.
 */
export interface Check {
  name: string;
  description: string;
  run(ctx: CheckContext): Promise<Finding[]>;
}

/**
 * Context for a scan-level check — one that reasons about the whole endpoint set
 * at once (e.g. inventory/discovery) rather than a single endpoint.
 */
export interface ScanCheckContext {
  endpoints: readonly Endpoint[];
  http: HttpClient;
  config: ScanConfig;
}

/**
 * A check that runs ONCE over the whole scan rather than per endpoint. Same
 * rules as {@link Check} (non-destructive, always returns, declares OWASP ref),
 * but it sees every endpoint so it can spot gaps between them and reality.
 */
export interface ScanCheck {
  name: string;
  description: string;
  run(ctx: ScanCheckContext): Promise<Finding[]>;
}

/**
 * The URL-encoded value for one path param: the spec's own example, or "1".
 * Header/auth reads don't need a real id; a placeholder that yields a 404 still
 * carries the response headers and status we inspect.
 */
export function pathParamValue(endpoint: Endpoint, name: string): string {
  return encodeURIComponent(endpoint.pathParamValues.get(name) ?? "1");
}

/** Build a concrete, requestable path by filling in each `{param}`. */
export function concretePath(endpoint: Endpoint): string {
  return endpoint.path.replace(/\{([^}]+)\}/g, (_token, name: string) =>
    pathParamValue(endpoint, name),
  );
}

/** Convenience for the `endpoint` field of a Finding, e.g. "GET /users/{id}". */
export function endpointLabel(endpoint: Endpoint): string {
  return `${endpoint.method} ${endpoint.path}`;
}
