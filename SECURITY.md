# Security Policy

## Responsible use

apicheck is a **defensive** tool for scanning APIs you own or are explicitly
authorized to test. It is observational and non-destructive by design, and it
requires you to affirm authorization (`--i-am-authorized`) before it runs. Using
it against systems you do not own or have permission to test may be illegal — see
[docs/safety.md](docs/safety.md).

## Reporting a vulnerability in apicheck itself

If you find a security issue in apicheck (for example, a way it could send an
unsafe request, bypass the authorization gate, or leak data it read), please
report it privately:

- Preferred: open a **GitHub private security advisory** ("Report a
  vulnerability" under the repository's Security tab).
- Or contact the maintainer at **hoysengleang617@gmail.com**.

Please do not open a public issue for a security report. We'll acknowledge
receipt, investigate, and coordinate a fix and disclosure timeline with you.

## Supported versions

apicheck is pre-1.0; security fixes land on the latest release. Pin a version in
CI and update regularly.
