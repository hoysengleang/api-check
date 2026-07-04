import type { Finding } from "./checks/types.js";

/**
 * Finding suppression. A rule is `<checkGlob>:<endpointGlob>`, where `*` matches
 * any characters. Examples:
 *   rate-limit:*              → drop every rate-limit finding
 *   *:GET /legacy             → drop everything on GET /legacy
 *   security-headers:GET /health
 * A bare rule with no `:` is treated as `<checkGlob>:*`.
 *
 * Suppressed findings are removed before reporting and the exit code, so a known
 * / accepted issue can't keep a CI gate red. This is what lets the gate survive.
 */

interface IgnoreRule {
  check: string;
  endpoint: string;
}

/** Strip comments/blank lines from an ignore-file's text into rule strings. */
export function parseIgnoreFileText(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

export function applyIgnores(
  findings: Finding[],
  ruleStrings: readonly string[],
): { kept: Finding[]; suppressed: Finding[] } {
  const rules = ruleStrings.map(parseRule);
  if (rules.length === 0) return { kept: [...findings], suppressed: [] };

  const kept: Finding[] = [];
  const suppressed: Finding[] = [];
  for (const f of findings) {
    const isSuppressed = rules.some(
      (r) => match(r.check, f.check) && match(r.endpoint, f.endpoint),
    );
    (isSuppressed ? suppressed : kept).push(f);
  }
  return { kept, suppressed };
}

function parseRule(raw: string): IgnoreRule {
  const idx = raw.indexOf(":");
  if (idx === -1) return { check: raw.trim() || "*", endpoint: "*" };
  return {
    check: raw.slice(0, idx).trim() || "*",
    endpoint: raw.slice(idx + 1).trim() || "*",
  };
}

/** Suppression glob: `*` matches any characters, `?` one; else literal. */
function match(pattern: string, value: string): boolean {
  let out = "";
  for (const ch of pattern) {
    if (ch === "*") out += ".*";
    else if (ch === "?") out += ".";
    else out += /[.*+?^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
  }
  return new RegExp(`^${out}$`).test(value);
}
