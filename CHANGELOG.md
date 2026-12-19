# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `--only <check>` and `--skip <check>` (repeatable, also `only` / `skip` in the
  config file) choose which per-endpoint and scan-level checks run. An unknown
  name, or a selection that leaves no checks, exits `2`.
- Path parameters are filled with the spec's own `example`, `examples`, `default`
  or `enum` value instead of always `1`, which reduces "inconclusive" warnings.
  OpenAPI 3 and Swagger 2 are supported.

### Changed

- Because the base URL's path prefix is now kept, a base URL that repeats a prefix
  already present in the spec's paths requests it twice; drop it from the base
  URL. The shadow-endpoint probe also runs under the prefix, not at the host root.

### Fixed

- The base URL's path prefix was dropped, so `https://host/api/v1` scanned
  `https://host/users` instead of `https://host/api/v1/users`.
- A spec path such as `//other-host/x` could send credentials to another host.
  Requests now always stay on the base URL's origin and under its prefix.
- idor and bfla were skipped, and rate-limit, cookie-flags and excessive-data ran
  unauthenticated, when identities were set with `--auth-header-a/-b`.
- Blank auth header values no longer count as a configured identity.
- Operations with optional auth (`security: [{}, …]`) were treated as requiring
  it, so missing-auth reported a false failure.
- `--concurrency`, `--rate-limit-burst` and `--timeout` reject anything but a
  positive whole number, instead of reading `8abc` as `8`.
- The version in `--version`, SARIF output and the user agent comes from
  `package.json`, and the user agent links to the right repository.
- A malformed `--auth-header-a/-b` value was printed in the error, which could leak
  a key into CI logs.
- idor reported a false failure on public endpoints.
- Large `--json` and `--sarif` output could be cut off when piped.
- A scan that tested nothing exited `0`. It now exits `2` when the API never
  responds, no endpoint matches the filters, or no selected check applies.
- `--timeout` values too large for a timer are rejected.
- The CLI hung on terminals that report a width of 0 columns.

## [0.1.0]

Initial release.

### Added

- **CLI** (`apicheck scan <baseUrl> --spec <spec> --i-am-authorized`) built on
  commander, with an authorization gate enforced in config validation.
- **Discovery** of endpoints from an OpenAPI/Swagger spec (file or URL), including
  `requiresAuth`, path params, and the `deprecated` flag.
- **HTTP client** over undici: per-identity auth (Bearer or custom headers),
  timeouts, bounded retries, self-throttling, a safe-method guard
  (`unsafeRequest` for anything but GET/HEAD/OPTIONS), and an unpaced-but-bounded
  burst mode.
- **11 checks across 6 OWASP API Top 10 categories:**
  - security-headers (API8), missing-auth (API5/API2), rate-limit (API4),
    idor (API1), excessive-data (API3), cors (API8), cookie-flags (API8),
    info-disclosure (API8), bfla (API5);
  - scan-level: shadow-endpoints (API9), inventory-drift (API9).
- **Reporters:** colored terminal, `--json`, and `--sarif` (SARIF 2.1.0 for
  code-scanning dashboards).
- **Path filters** `--include` / `--exclude` (globs), **flexible auth**
  `--auth-header-a/-b`, a **config file** (`apicheck.config.json`), and **finding
  suppression** (`.apicheckignore`).
- Exit codes: `1` when a finding meets `--fail-on`, `2` on configuration/spec
  errors, `0` otherwise.

[Unreleased]: https://github.com/hoysengleang/api-check/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/hoysengleang/api-check/releases/tag/v0.1.0
