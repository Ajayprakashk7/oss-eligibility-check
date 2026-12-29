# Security policy

`oss-eligibility-check` reads only public data from GitHub, npm, PyPI,
crates.io, RubyGems, ecosyste.ms, deps.dev, and OpenSSF Scorecard. It has
zero runtime dependencies and never sends your token anywhere except
`api.github.com` (as the `Authorization` header, only if you set
`GITHUB_TOKEN`).

## Reporting a vulnerability

Please report security issues privately via GitHub Security Advisories on
this repository ("Security" tab → "Report a vulnerability"), rather than a
public issue. Include the version, Node version, and steps to reproduce.

We aim to acknowledge reports within 7 days. Please do not include real
tokens or credentials in reports — redact them.

## Supported versions

The latest 1.x release receives security fixes.
