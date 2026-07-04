---
name: apicheck
description: >
  Project context and engineering conventions for apicheck — an open-source CLI
  that scans HTTP APIs for common security and hygiene problems (missing security
  headers, unauthenticated endpoints, missing rate limits, IDOR / broken object-
  level access, information disclosure). It reads an OpenAPI/Swagger spec to
  discover endpoints, runs a set of independent, NON-DESTRUCTIVE check modules
  against each one, and reports findings to the terminal and as JSON for CI.
  Stack is Node.js + TypeScript (strict), commander, undici, @apidevtools/swagger-
  parser, zod, chalk. USE THIS SKILL whenever working on any part of apicheck —
  the CLI, spec discovery, the HTTP client, any check module, the reporters, config,
  or CI packaging — even if the request does not name the project explicitly. It
  encodes safety rules (the scanner must never exploit, modify, or exfiltrate) and
  the Check-module contract that everything hangs off; both are easy and costly to
  get wrong.
---

# apicheck

## What this is

An open-source command-line tool that helps backend developers find the boring-
but-critical security and hygiene problems in their own APIs before they ship.
It sits in the gap between "run curl by hand" and heavyweight scanners like OWASP
ZAP: point it at a base URL plus an OpenAPI spec, and it auto-discovers every
endpoint and runs a checklist mapped to the **OWASP API Security Top 10**.

Primary user: the developer testing their **own** staging/production API. It is a
defensive tool. See the safety section — it is the first-class constraint, not a
footnote.

Example intended UX:

```
$ apicheck scan https://staging.example.com --spec openapi.json --token-a $A --token-b $B
✔ 42 endpoints discovered from openapi.json
✖ GET  /users/{id}          IDOR — token B read token A's resource        (API1)
✖ POST /orders              no rate limit — 200 reqs/10s all accepted     (API4)
⚠ GET  /admin/settings      missing security headers: HSTS, X-CTO         (API8)
✔ POST /auth/login          rate limited after 20 reqs
Scanned 42 endpoints · 3 fail · 1 warn · 38 pass
```

## Non-negotiable safety model (read this first)

apicheck is **observational and non-destructive by design**. This is what makes
it a legitimate security tool rather than an attack tool, and it is also just
correct engineering. Honor these by default; never relax them to "make a check
work."

1. **Never exploit, modify, or exfiltrate.** Checks OBSERVE and REPORT. A check
   may send a request and inspect the response. A check may NOT delete data,
   place real orders, escalate privileges, dump databases, or persist anything
   it reads. IDOR is proven by reading a single resource id across two tokens and
   comparing — not by enumerating or harvesting.
2. **Read-only HTTP by default.** Checks target safe methods (GET, HEAD, OPTIONS)
   unless a check is explicitly opted into a write method AND the target is
   understood to be disposable (staging). Destructive methods (DELETE, and
   mutating POST/PUT/PATCH against real records) are never sent as part of a
   default scan.
3. **Authorization is required and explicit.** The user must affirm they own or
   are permitted to test the target. Enforce this in the CLI (an ownership
   confirmation / `--i-am-authorized` flag or interactive prompt). Put the
   "only scan systems you are authorized to test" notice in `--help` and the
   README. This mirrors every reputable scanner (ZAP, Nuclei, sqlmap).
4. **Throttle ourselves.** The scanner must not DoS a small staging box. Respect
   a global concurrency cap and per-host rate limit. The rate-limit *check* is
   the one intentional, bounded burst — and it is bounded (see the check spec).
5. **No injection payloads in v1.** SQL/NoSQL/command-injection probing is high
   false-positive and risky to do safely; it is explicitly out of scope for the
   first versions. Do not add it without a dedicated safe-payload design.

If a requested feature conflicts with the above, stop and flag it rather than
implementing it.

## Tech stack (locked — do not substitute)

- Language/runtime: **Node.js 20+ and TypeScript in `strict` mode.** Strict is
  mandatory; it is half the point of the project (learning TS well).
- CLI framework: **commander**.
- Spec parsing: **@apidevtools/swagger-parser** (validates + dereferences
  OpenAPI 2/3). This is the endpoint-discovery backbone.
- HTTP: **undici** (`request` / `Pool`). Fast, modern, native. No axios.
- Config validation: **zod** (schemas double as the source of TS types via
  `z.infer`).
- Terminal output: **chalk** (colors) + **ora** (spinners).
- Dev tooling: **tsx** (run TS directly in dev), **tsup** (bundle for
  distribution), **vitest** (tests), **eslint** + **prettier**.
- Later, optional: **Bun** `--compile` to ship a single binary. Do NOT adopt Bun
  as the primary runtime yet; get the Node MVP working first.

Do not pull in Python, Go, axios, jest, or a second CLI framework. If a task
seems to need one of those, it's a signal to reconsider the approach.

## Architecture — one data flow, three stages

The entire tool is: **discover → run checks → report.** Each stage is
independent and testable in isolation. Most design mistakes come from letting a
check reach around this flow (e.g. a check parsing the spec itself, or writing
directly to the terminal). Keep them separate.

```
OpenAPI spec ──▶ discovery ──▶ Endpoint[] ──▶ [ Check, Check, Check … ] ──▶ Finding[] ──▶ report (terminal + json)
                                                    ▲
                                              HttpClient + ScanConfig
```

- **discovery** turns a spec file/URL into a normalized `Endpoint[]`. It knows
  nothing about checks or HTTP requests.
- **checks** are independent modules implementing one interface (below). Each
  takes an endpoint + shared context, returns `Finding[]`. A check knows nothing
  about how findings are displayed or how endpoints were discovered.
- **report** turns `Finding[]` into human output and machine (JSON) output. It
  knows nothing about how findings were produced.
- **http** and **config** are shared context passed into checks — never global
  singletons a check reaches for.

## Repo structure

```
apicheck/
├── src/
│   ├── index.ts              # CLI entry — commander setup, wires the pipeline
│   ├── types.ts              # shared domain types (Endpoint, Finding, Severity)
│   ├── config.ts             # zod-validated ScanConfig + loader
│   ├── discovery/
│   │   └── openapi.ts        # spec → Endpoint[]
│   ├── http/
│   │   └── client.ts         # undici wrapper: auth, timeout, retry, throttle
│   ├── checks/
│   │   ├── types.ts          # THE Check interface + CheckContext (key abstraction)
│   │   ├── index.ts          # registry: the ordered list of all checks
│   │   ├── security-headers.ts
│   │   ├── missing-auth.ts
│   │   ├── rate-limit.ts
│   │   └── idor.ts
│   └── report/
│       ├── terminal.ts       # chalk pretty output
│       └── json.ts           # machine-readable output for CI
├── references/               # deeper docs (load only when relevant)
│   ├── architecture.md
│   ├── checks.md             # per-check spec + how to add a new check
│   └── safety.md             # the full safety/legal rationale
├── package.json
├── tsconfig.json
└── README.md
```

## The one contract everything hangs off

Every check implements this. Adding a check is writing one new file and adding
it to the registry in `checks/index.ts` — never editing existing checks. This is
the extensibility that lets contributors add checks, and it's the core TS lesson
(interfaces, async, discriminated unions).

```typescript
// src/checks/types.ts
export type Severity = "pass" | "warn" | "fail";

export interface Finding {
  check: string;           // "security-headers"
  endpoint: string;        // "GET /users/{id}"
  severity: Severity;
  message: string;
  owaspRef?: string;       // "API8:2023"
}

export interface CheckContext {
  endpoint: Endpoint;
  http: HttpClient;
  config: ScanConfig;
}

export interface Check {
  name: string;
  description: string;
  run(ctx: CheckContext): Promise<Finding[]>;
}
```

Rules for checks:
- A check is **pure with respect to the outside world** except for HTTP via
  `ctx.http`. No direct `console.log`, no reading files, no global state.
- A check **always returns**, even on pass — emit a `pass` Finding so the report
  can show coverage. Never throw for an expected negative result; throw only on
  genuine operational failure (network down), and let the runner catch it.
- A check **declares its OWASP ref** so output is credible and traceable.
- A check is **non-destructive** (see safety model). If it can't be proven
  without a write/exploit, it doesn't ship in v1.

## The checks (v1 scope, in build order)

Full per-check specs live in `references/checks.md`. Summary and order:

1. **security-headers** (API8:2023 — Security Misconfiguration). GET the
   endpoint; inspect response headers for HSTS, `X-Content-Type-Options`,
   `X-Frame-Options`/CSP, cache-control on sensitive routes. Safe, no auth
   needed, zero false-positive risk. **Build first** — it exercises the whole
   pipeline end to end.
2. **missing-auth** (API2/API5). Request an endpoint the spec marks as requiring
   auth with NO credentials; flag unexpected 2xx. Teaches config + auth handling.
3. **rate-limit** (API4:2023 — Unrestricted Resource Consumption). Send a
   *bounded* burst (default 20, capped, configurable) to a single safe endpoint;
   detect whether any 429 / throttling appears. Teaches `Promise.all`, timing,
   and self-throttling. This is the one deliberate burst — keep it bounded.
4. **idor** (API1:2023 — Broken Object Level Authorization). Highest value,
   build last. Needs two tokens. For an endpoint with an object id, fetch a
   resource as token A, then request the *same* id as token B; if B reads A's
   resource, that's a finding. Proven by a **single** cross-read, never by
   enumeration/harvesting.

Explicitly **out of scope for v1**: injection probing, auth brute force,
business-logic abuse, anything destructive.

## Build order (each step ships something usable)

1. **Hello CLI** — commander prints version/help. Learn: project setup,
   `tsconfig` strict, `tsx`, npm scripts.
2. **Discovery** — parse an OpenAPI file, print discovered `Endpoint[]`. Learn:
   types, async, consuming a library's types.
3. **security-headers check + terminal reporter** — first real, useful output.
   This is a legitimate, shippable **v0.1** (discovers endpoints + reports header
   problems). Learn: the Check interface, undici, discriminated unions in the
   reporter.
4. **JSON reporter + `--json` flag** — makes it CI-usable (Bitbucket Pipelines).
5. **missing-auth check** — introduces `ScanConfig` + auth wiring.
6. **rate-limit check** — concurrency + self-throttle.
7. **idor check** — two-token flow. Now it's a genuinely valuable **v1.0**.
8. Polish: `--help` safety notice, README with the authorization disclaimer,
   `tsup` build, publish to npm, add `vitest` tests per check.

Ship after step 3 and again after step 7. Don't wait for "complete."

## Conventions

- `tsconfig.json` has `"strict": true`, `"noUncheckedIndexedAccess": true`. Fix
  types properly; do not paper over with `any` or `!`.
- Config types come from zod schemas via `z.infer` — define the schema once,
  infer the type, never hand-write a parallel interface.
- Every check gets a matching `*.test.ts` under vitest before it's considered
  done. Mock HTTP; never hit a live target in unit tests.
- Findings, not `console.log`, are how checks communicate. Only the reporter
  prints.
- Exit code: non-zero if any `fail` finding exists (so CI fails the build).
  `--fail-on warn` can raise the bar to warnings too.

## Where to read more (load only when relevant)

- `references/architecture.md` — fuller pipeline breakdown, the discovery
  normalization shape, the HTTP client's throttle/retry contract, exit-code and
  CI behavior.
- `references/checks.md` — the precise spec for each check (inputs, request
  shape, pass/warn/fail thresholds, OWASP mapping) and the step-by-step recipe
  for adding a new check. Read before writing or changing any check.
- `references/safety.md` — the full legal/ethical rationale and the exact
  non-destructive rules each check must satisfy. Read before adding a check that
  sends anything other than a safe read.
