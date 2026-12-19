# apicheck — Check specifications

Read this before writing or modifying any check. Every check implements the
`Check` interface from `src/checks/types.ts`, is non-destructive (see
`safety.md`), always returns a `Finding[]` (including `pass`), and declares an
OWASP reference.

## How to add a new check (the recipe)

1. Create `src/checks/<name>.ts` exporting a `Check` object.
2. Implement `run(ctx)`: use only `ctx.http`, `ctx.endpoint`, `ctx.config`.
3. Return a `Finding[]`. Emit `pass` when nothing is wrong so coverage shows.
4. Set `owaspRef` on findings.
5. Register it in `src/checks/index.ts` (append to the ordered `checks` array).
6. Add `src/checks/<name>.test.ts` (vitest, mocked HTTP). Do not hit a live API.
7. If the check needs to send anything other than GET/HEAD/OPTIONS, stop and
   re-read `safety.md` first — v1 checks must not.

That's the whole extension surface. You never edit another check to add one.

---

## 1. security-headers  (API8:2023 — Security Misconfiguration)

**Build first.** Exercises the full pipeline with zero risk.

- Request: `GET` (or `HEAD`) the endpoint's base path, no auth required.
- Inspect response headers (lower-cased). Check for the presence of:
  - `strict-transport-security` (HSTS) — required on https targets.
  - `x-content-type-options: nosniff`.
  - `x-frame-options` OR a `content-security-policy` with `frame-ancestors`.
  - On endpoints that look sensitive (auth/admin/user paths): a `cache-control`
    that isn't permissive (`no-store` preferred).
- Result:
  - `pass` — all expected headers present.
  - `warn` — one or more recommended headers missing (list which).
  - never `fail` on its own (a missing header is a warning, not a breach).
- `message` example: `missing security headers: HSTS, X-Content-Type-Options`.

## 2. missing-auth  (API2:2023 / API5:2023 — Broken Auth / Function-level Auth)

- Applies only to endpoints where `endpoint.requiresAuth === true`.
- Request the endpoint with **no** `Authorization` header.
- Interpret status:
  - `2xx` → `fail`: an endpoint that should require auth returned data
    unauthenticated. This is the real finding.
  - `401` / `403` → `pass`: correctly rejected.
  - `404` / `405` / `429` → `warn` ("inconclusive — got N without auth"); don't
    claim a pass or fail we can't justify.
- Non-destructive: only ever a safe read. Never send a body.
- `owaspRef`: `API5:2023` (or `API2:2023` for auth endpoints).

## 3. rate-limit  (API4:2023 — Unrestricted Resource Consumption)

The one check that deliberately bursts. Keep it **bounded and safe.**

- Pick a single safe idempotent endpoint (prefer a GET; skip if none suitable).
- Send `config.rateLimitBurst` requests (default 20, hard-capped at 100)
  concurrently but within `config.concurrency`.
- Watch for throttling signals: any `429`, `Retry-After`, or a
  `RateLimit-*` / `X-RateLimit-*` header, or a clear latency cliff.
- Result:
  - `pass` — throttling observed (good).
  - `fail` — all N accepted with no sign of any limit.
  - `warn` — ambiguous (some errors but not clearly rate limiting).
- **Never** escalate the burst to "prove" a limit is absent; N is fixed and
  bounded. This check must never be pointed at an endpoint that mutates data.

## 4. idor  (API1:2023 — Broken Object Level Authorization)

Highest value; build last. Requires both identities;
test with `hasIdentity(config, "a" | "b")`, never `config.tokens` directly.

- Applies to endpoints with an object id path param (e.g. `/users/{id}`,
  `/orders/{id}`).
- Step 1: as **token A**, GET a resource and capture one id A legitimately owns
  (from the response, or a caller-supplied known id). Read a **single** resource.
- Step 2: as **token B**, GET that same id.
- Interpret:
  - B gets `2xx` with A's resource → `fail`: broken object-level authorization.
    If the spec declares no auth, read the same id once with no credentials first;
    if that returns the same body the object is public → `pass`.
  - B gets `403` / `404` → `pass`: correctly isolated.
  - inconclusive (can't obtain an id, ambiguous response) → `warn`.
- **Non-destructive proof only:** a single cross-read comparison. Never enumerate
  ids, never harvest multiple records, never write. Proving the class with one
  controlled read is sufficient and is the ethical line.
- Skip cleanly (emit nothing or a single informational `warn`) when both tokens
  aren't provided — don't fail the scan for missing optional config.

---

## False positives — the credibility budget

A security tool loses trust the first time it cries wolf. Bias toward `warn` over
`fail` when a result is ambiguous, and always say *why* in `message`. A `fail`
should be something the user can reproduce in one curl. Over-reporting is worse
than under-reporting for adoption.
