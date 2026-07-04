/**
 * Minimal glob matching — enough for path and finding-suppression patterns
 * without pulling in a dependency. Supports:
 *   `*`  — any run of characters except `/`
 *   `**` — any run of characters including `/`
 *   `?`  — a single character except `/`
 * Everything else is matched literally. Matching is full-string (anchored).
 */
export function globToRegExp(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        out += ".*";
        i++; // consume the second star
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else {
      out += escapeLiteral(ch);
    }
  }
  return new RegExp(`^${out}$`);
}

export function matchGlob(pattern: string, value: string): boolean {
  return globToRegExp(pattern).test(value);
}

/** True if `value` matches any of the patterns (empty list ⇒ false). */
export function matchesAny(patterns: readonly string[], value: string): boolean {
  return patterns.some((p) => matchGlob(p, value));
}

function escapeLiteral(ch: string): string {
  return /[.*+?^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
}
