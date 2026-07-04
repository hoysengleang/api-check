---
name: New check proposal
about: Propose a new OWASP API Top 10 check
title: "check: "
labels: check, enhancement
---

**Check name**
kebab-case, e.g. `verbose-errors`.

**OWASP mapping**
Which OWASP API Top 10 item, e.g. `API8:2023`.

**What it detects**
The weakness class, and the pass / warn / fail conditions.

**How it stays non-destructive**
Exactly which safe request(s) it sends and what it inspects. It must observe and
report only — no exploiting, harvesting, or writes. See
[docs/safety.md](../../docs/safety.md).

**False-positive risk**
How you'll keep it credible (bias toward `warn` when ambiguous).
