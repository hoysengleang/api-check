## What & why

<!-- What does this change and why? Link any related issue. -->

## Checklist

- [ ] `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` all pass
- [ ] Added/updated tests (mocked HTTP — no live targets in unit tests)
- [ ] Findings use `owaspRef` and bias toward `warn` when ambiguous
- [ ] Non-destructive: sends only safe reads; does not call `unsafeRequest()`
- [ ] Docs updated if behavior/flags changed (README / docs/)

## Notes for reviewers

<!-- Anything worth calling out. -->
