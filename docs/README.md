# apicheck

A small, **non-destructive** command-line tool that scans your **own** HTTP APIs
for common security and hygiene problems — mapped to the
[OWASP API Security Top 10](https://owasp.org/API-Security/). Point it at a base
URL plus an OpenAPI spec; it auto-discovers every endpoint and runs a set of
independent checks, reporting to your terminal and as JSON for CI.

It fills the gap between "run curl by hand" and heavyweight scanners like OWASP
ZAP.

> ⚠️ **Only scan systems you own or are explicitly authorized to test.**
> apicheck observes and reports; it never exploits, modifies, or exfiltrates
> data. You must pass `--i-am-authorized` to run a scan.

## Install

```bash
npm install        # dev
npm run build      # produces dist/
npm link           # optional: makes `apicheck` available globally
```

Requires Node.js 20+.

## Usage

```bash
apicheck scan <baseUrl> --spec <openapi.json|url> --i-am-authorized [options]
```

Example:

```bash
apicheck scan https://staging.example.com \
  --spec ./openapi.json \
  --token-a "$TOKEN_A" \
  --token-b "$TOKEN_B" \
  --i-am-authorized
```

Options:

| Flag | Meaning |
|------|---------|
| `--spec <path>` | OpenAPI/Swagger spec (file path or URL) — **required** |
| `--i-am-authorized` | Affirm you may scan the target — **required** |
| `--token-a`, `--token-b` | Bearer tokens for two identities (auth / IDOR checks) |
| `--concurrency <n>` | Max concurrent requests (default 8, max 20) |
| `--rate-limit-burst <n>` | Burst size for the rate-limit check (default 20, max 100) |
| `--timeout <ms>` | Per-request timeout (default 10000) |
| `--fail-on <fail\|warn>` | Exit non-zero on this severity or higher (default `fail`) |
| `--json` | Emit machine-readable JSON to stdout (for CI) |
| `--show-passes` | Also print passing findings |

Exit code is `1` when any finding meets `--fail-on`, so it works as a CI gate.

## Checks (v1)

| Check | OWASP | Status |
|-------|-------|--------|
| security-headers | API8:2023 | ✅ implemented |
| missing-auth | API5:2023 | ⬜ planned |
| rate-limit | API4:2023 | ⬜ planned |
| idor | API1:2023 | ⬜ planned |

Injection, brute-force, and business-logic abuse are intentionally **out of
scope** — see `references/safety.md`.

## Development

```bash
npm run dev -- scan https://httpbin.org --spec ./spec.json --i-am-authorized
npm test          # vitest
npm run lint
```

## Continuing the build (for AI agents & contributors)

The full project context, architecture, conventions, safety model, and per-check
specs live in **`SKILL.md`** and the **`references/`** folder. An agentic coding
tool (Claude Code, Cursor) should read `SKILL.md` first, then the relevant
reference doc, before implementing the remaining checks. The build order and the
`Check` contract are documented there — every new check is one new file in
`src/checks/` plus a line in `src/checks/index.ts`.

## License

MIT
