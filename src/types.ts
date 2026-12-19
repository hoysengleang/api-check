/**
 * Shared domain types. Keep these small and stable — discovery, the HTTP client,
 * checks, and the reporters all depend on them.
 *
 * `Finding`, `Severity`, `Check`, and `CheckContext` intentionally live in
 * `checks/types.ts` because they are the check contract. `Endpoint` lives here
 * because discovery and the HTTP layer both use it.
 */

export type HttpMethod =
  | "GET"
  | "HEAD"
  | "OPTIONS"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE";

/** Methods the HTTP client permits without an explicit `unsafeRequest`. */
export const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"] as const;
export type SafeMethod = (typeof SAFE_METHODS)[number];

export function isSafeMethod(method: string): method is SafeMethod {
  return (SAFE_METHODS as readonly string[]).includes(method);
}

/** A single operation discovered from an OpenAPI/Swagger spec. */
export interface Endpoint {
  method: HttpMethod;
  /** Templated path exactly as in the spec, e.g. "/users/{id}". */
  path: string;
  operationId?: string;
  /** Derived from the spec's security requirements. */
  requiresAuth: boolean;
  /** Names of the `{…}` params in the path, e.g. ["id"]. */
  pathParams: string[];
  /** Usable example values from the spec, by param name (not URL-encoded). */
  pathParamValues: ReadonlyMap<string, string>;
  /** The operation's `deprecated: true` flag from the spec. */
  deprecated: boolean;
}
