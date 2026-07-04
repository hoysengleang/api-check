import type { Endpoint } from "./types.js";
import { matchesAny } from "./glob.js";

/**
 * Keep an endpoint when it matches an include pattern (or none are given) and
 * matches no exclude pattern. Patterns are globs matched against the templated
 * path, e.g. `--include "/v1/**"` or `--exclude "/admin/**"`.
 */
export function isPathAllowed(
  path: string,
  include: readonly string[],
  exclude: readonly string[],
): boolean {
  if (matchesAny(exclude, path)) return false;
  if (include.length > 0 && !matchesAny(include, path)) return false;
  return true;
}

export function filterEndpoints(
  endpoints: readonly Endpoint[],
  include: readonly string[],
  exclude: readonly string[],
): Endpoint[] {
  return endpoints.filter((e) => isPathAllowed(e.path, include, exclude));
}
