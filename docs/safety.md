# apicheck — Safety, ethics, and the non-destructive contract

Read this before adding any check that sends anything other than a safe read, and
before touching the HTTP client's method guard or the authorization flow. These
rules are what make apicheck a legitimate defensive tool. They are not optional
polish; they are the design.

## Why this matters

A tool that probes an API for weaknesses looks, from the server's side, like an
attack. The difference between a security tool and an attack tool is not the
requests it *can* send — it's the discipline about what it *will* send and
against what. apicheck earns trust (and stars, and safe adoption) by being
provably non-destructive and authorization-gated. Reputable scanners (OWASP ZAP,
Nuclei, sqlmap) all foreground this; apicheck does too.

## The five rules (restated, authoritative)

1. **Observe and report — never exploit, modify, or exfiltrate.** A check may
   send a request and read the response. It may not delete, mutate real records,
   escalate privileges, dump data stores, or persist anything it read. Findings
   describe a weakness class; they do not carry harvested data.

2. **Read-only by default; writes are gated and greppable.** The HTTP client's
   default `request()` permits only GET / HEAD / OPTIONS. Any other method
   requires the separate `unsafeRequest()` method so writes cannot happen by
   accident and are trivially findable in code review. v1 checks never call it.

3. **Authorization is affirmed and enforced.** The `ScanConfig.authorized` field
   is a literal `true` that the CLI only sets from an explicit
   `--i-am-authorized` flag or interactive confirmation. Config validation
   refuses to run without it. `--help` and the README carry the notice: *only
   scan systems you own or are explicitly authorized to test.*

4. **Self-throttle; never DoS.** A global concurrency cap and per-host pacing
   keep the scanner from knocking over a small staging box. The rate-limit check
   is the single intentional burst and is hard-capped (≤100) and never pointed at
   a mutating endpoint.

5. **No injection / brute-force / business-logic abuse in v1.** These are high
   false-positive and/or destructive and are explicitly out of scope. Adding any
   of them later requires a dedicated safe-payload design reviewed against this
   document — not an incremental "just one more check."

## Proving a vulnerability without exploiting it

The ethical line is: **demonstrate the class with the minimum safe observation.**

- IDOR is proven by **one** cross-token read of a **single** id, then comparing —
  not by enumerating `/users/1..1000`.
- Missing auth is proven by one unauthenticated read returning data — not by then
  using that access to pull more.
- Missing rate limit is proven by a **bounded** burst — not by escalating until
  the server falls over.

If a check cannot be proven within these limits, it does not ship. "We could
detect more if we exploited a bit" is exactly the reasoning this document
exists to reject.

## What to do when a request conflicts with this

Stop and flag it. If a feature request, a check idea, or a "make it more
powerful" ask would require exploiting, harvesting, writing to real data, or
removing the authorization gate, do not implement it silently. Surface the
conflict and propose the non-destructive version instead.
