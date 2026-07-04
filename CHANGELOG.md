# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/hoysengleang/apicheck/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/hoysengleang/apicheck/releases/tag/v0.1.0
