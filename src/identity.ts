import type { ScanConfig } from "./config.js";

export type IdentityLabel = "a" | "b";

/**
 * Whether custom auth headers carry a credential. Blank values don't count: they
 * usually mean an unset CI variable, and sending them would be an anonymous
 * request that checks would misread as a denied identity.
 */
export function hasAuthHeaders(
  headers: Record<string, string> | undefined,
): headers is Record<string, string> {
  return Object.values(headers ?? {}).some((value) => value.trim() !== "");
}

/**
 * Whether identity A or B is configured, by token or by custom auth headers.
 * Checks must use this rather than reading `config.tokens` directly.
 */
export function hasIdentity(
  config: Pick<ScanConfig, "tokens" | "authHeaders">,
  label: IdentityLabel,
): boolean {
  return Boolean(config.tokens[label]) || hasAuthHeaders(config.authHeaders[label]);
}
