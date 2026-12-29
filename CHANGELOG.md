# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/); versions follow SemVer.

## [1.0.0] - 2026-12-30

Complete product release. Every measurable Anthropic scale track is now
computed from public evidence; anything unmeasurable is reported `UNKNOWN`
with a manual-verification path, never guessed.

### Added
- Per-repo unique external contributors with merged PRs in the last 12 months
  (paginated closed-PR crawl, owner/bot exclusion, truncation reported as a floor).
- Package downloads: npm (last-month), PyPI (pypistats), crates.io (30-day
  daily-series sum), RubyGems (total only — no public monthly API, so monthly
  is honestly `UNKNOWN` and excluded from the combined total).
- Package auto-discovery from top repos, counted only when registry metadata
  points back at the repo; explicit `--package registry:name` flags.
- Dependents per package from ecosyste.ms (dependent repos + packages),
  cross-checked with deps.dev where available.
- OpenSSF Scorecard signal for the top repo (clearly labelled as *not* the
  criticality score, which has no per-repo API and stays `UNKNOWN`).
- PR review count (12 mo) and per-repo release counts as maintenance signals.
- `--markdown`, `--application-draft` (truthful, evidence-only, with `[TODO]`s),
  `--watch <previous.json>` progress diffing, `--output`, `--repos`,
  `--no-discover`, `--require-eligible` (exit 3), documented exit codes.
- Gap-to-bar and a concrete next action on every failing/unknown check.
- GitHub Action (`action.yml`, composite) with report/scale-bar outputs.
- Comprehensive mocked-fetch test suite (no network in tests).

### Changed
- README no longer claims `npx` availability before npm publication;
  clone-and-run instructions instead.
- Tests run against the built `dist/` so Node 20 is covered in CI.

## [0.1.0] - 2026-12-27

Initial release: account age, 90-day activity, OSI licence, external merged
PRs; contributors/downloads/dependents/OpenSSF reported as `UNKNOWN` stubs.
