# Contributing to apicheck

Thanks for helping make apicheck better! It's a small, deliberately-scoped tool,
which makes it a friendly place to land your first open-source PR.

## Ground rules (read these first)

apicheck is a **non-destructive, authorization-gated** security tool. That's the
whole point — see [docs/safety.md](docs/safety.md). Contributions must honor it:

- Checks **observe and report** — never exploit, modify, or exfiltrate.
- Requests go through `ctx.http`. Its default `request()` permits only
  GET / HEAD / OPTIONS; writes require the separate `unsafeRequest()`, which v1
  checks must never call.
- **No injection, SSRF, brute-force, or business-logic-abuse checks.** They
  require sending attack payloads and are out of scope by design.

If an idea needs any of the above, open an issue to discuss the safe version
first rather than sending a PR.

## Development setup

```bash
npm install
npm run dev -- scan http://127.0.0.1:4010 --spec ./test/fixtures/openapi.json --i-am-authorized
```

Everything a PR must pass locally (and in CI):

```bash
npm run typecheck   # tsc --noEmit, strict
npm run lint        # eslint
npm test            # vitest (unit + end-to-end)
npm run build       # tsup -> dist/
```

## Adding a check — the whole recipe

A check is **one new file + one registry line + one test**. You never edit an
existing check. Scaffold it:

```bash
npm run new-check -- <kebab-name> [OWASP-ref]
# e.g. npm run new-check -- verbose-errors API8:2023
```

That creates `src/checks/<name>.ts` and `src/checks/<name>.test.ts` and registers
the check in `src/checks/index.ts`. Then:

1. Implement `run(ctx)` using only `ctx.http`, `ctx.endpoint`, `ctx.config`.
2. Return `Finding[]` — emit `pass` when nothing is wrong; return `[]` when the
   check doesn't apply to the endpoint. Never throw for an expected negative.
3. Set `owaspRef` on findings, and bias toward `warn` over `fail` when a result
   is ambiguous (see the "credibility budget" in
   [docs/checks.md](docs/checks.md)).
4. Fill in the test with mocked HTTP (`fakeHttp` in `test/helpers.ts`). **Never**
   hit a live target in a unit test.

**Scan-level checks** (that reason about the whole API at once, like
`shadow-endpoints`) implement `ScanCheck` and register in
`src/checks/scan-index.ts` instead.

Read [docs/architecture.md](docs/architecture.md) and
[docs/checks.md](docs/checks.md) before non-trivial changes.

## Style

- TypeScript `strict` + `noUncheckedIndexedAccess`. Fix types properly — no
  `any`, no non-null `!` to paper over a real gap.
- Config types come from the zod schema via `z.infer`; don't hand-write a
  parallel interface.
- Findings — not `console.log` — are how checks communicate. Only the reporters
  print.

## Pull requests

- Keep PRs focused; one check or one concern per PR.
- Make sure `typecheck`, `lint`, `test`, and `build` are all green.
- Describe what the check finds and include a test that proves it.

By contributing, you agree your work is licensed under the project's
[MIT License](LICENSE).
