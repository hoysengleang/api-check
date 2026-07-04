import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseIgnoreFileText } from "./ignore.js";

const DEFAULT_CONFIG = "apicheck.config.json";
const DEFAULT_IGNORE = ".apicheckignore";

/**
 * Load `apicheck.config.json` (or an explicit path). Returns `{}` when the
 * default file is absent, but throws if an explicitly-requested file is missing
 * or malformed. Values are validated later by {@link loadConfig}.
 */
export function loadConfigFile(explicitPath?: string): Record<string, unknown> {
  const resolved = resolve(process.cwd(), explicitPath ?? DEFAULT_CONFIG);
  if (!existsSync(resolved)) {
    if (explicitPath) throw new Error(`Config file not found: ${resolved}`);
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(resolved, "utf8"));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse config file ${resolved}: ${msg}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Config file ${resolved} must contain a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

/**
 * Load `.apicheckignore` (or an explicit path) into cleaned rule strings.
 * Returns `[]` when the default file is absent; throws for a missing explicit
 * path.
 */
export function loadIgnoreFile(explicitPath?: string): string[] {
  const resolved = resolve(process.cwd(), explicitPath ?? DEFAULT_IGNORE);
  if (!existsSync(resolved)) {
    if (explicitPath) throw new Error(`Ignore file not found: ${resolved}`);
    return [];
  }
  return parseIgnoreFileText(readFileSync(resolved, "utf8"));
}
