# oss-eligibility-check

[![CI](https://github.com/Ajayprakashk7/oss-eligibility-check/actions/workflows/ci.yml/badge.svg)](https://github.com/Ajayprakashk7/oss-eligibility-check/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Measure open-source maintenance and adoption evidence without inventing
numbers.** A local CLI and library gathers public GitHub and package-registry
signals, reports unknowns explicitly, and prepares evidence for review.

[Project site](https://ajayprakashk7.github.io/oss-eligibility-check/) ·
[Source releases](https://github.com/Ajayprakashk7/oss-eligibility-check/releases) ·
[Full synthetic example](examples/sample-report.md)

### What a report actually tells you

The following three checks come from the included offline, fictional profile
generator, not the author's account or real adoption.

| Verdict | Example evidence |
|---|---|
| **PASS** | Account age ≥ 2 years |
| **FAIL** | 37 external merged PRs; 63 below the published scale bar |
| **UNKNOWN** | OpenSSF criticality cannot be verified by this tool |

Generate that exact sample after building, with no GitHub or registry calls:

```sh
node examples/generate-fixture-example.mjs
```

The tool reports observations, gaps and evidence links, not a guarantee of
eligibility. The current program pages reviewed **30 December 2026** are
[Claude for Open Source](https://claude.com/contact-sales/claude-for-oss)
and [Codex for Open Source](https://openai.com/form/codex-for-oss/). Their
published offers are six-month subscriptions for selected applicants, and
selection remains discretionary. Recheck official terms before applying.

## Quick start

Build from source (Node.js 20 or newer, zero runtime dependencies):

```bash
git clone https://github.com/Ajayprakashk7/oss-eligibility-check.git
cd oss-eligibility-check
npm ci --ignore-scripts && npm run build
node dist/cli.js <github-username>
```

Unauthenticated GitHub API calls are rate-limited (60/hr per IP). Set
`GITHUB_TOKEN` (any read-only token) to raise the limit:

```bash
GITHUB_TOKEN=<your-token> node dist/cli.js <github-username>
```

## Usage

```bash
node dist/cli.js <username>                          # human report
node dist/cli.js <username> --json                   # machine-readable
node dist/cli.js <username> --markdown               # for issues/PRs/docs
node dist/cli.js <username> --application-draft      # truthful form answers from measured evidence
node dist/cli.js <username> --package npm:my-lib --package pypi:my_lib
node dist/cli.js <username> --json --output report.json
node dist/cli.js <username> --watch report.json      # progress diff vs a saved report
node dist/cli.js <username> --require-eligible       # exit 3 until a scale bar is met
```

Packages are also **auto-discovered** from your top repos — but counted only
when registry source metadata points back at an observed repository you own.
A same-named package without that connection is excluded. Explicit `--package` inputs must
also match a public registry source URL to an observed owned, non-fork,
non-archived repository; unverified downloads/dependents remain UNKNOWN.
That match is supporting evidence, not proof of registry account ownership.
Use `--package` for anything discovery misses, `--no-discover` to skip it, `--repos <n>` to widen the
per-repo crawl (default 5).

Exit codes: `0` report generated · `1` usage/fatal lookup error ·
`3` `--require-eligible` given and no measurable scale bar met yet.

## What it checks

**Anthropic — Claude for Open Source**

| Bar | How it's measured |
|---|---|
| GitHub account ≥ 2 years | ✅ GitHub API |
| Public OSS activity in last 90 days | ✅ Events + repo pushes |
| OSI-licensed project | ✅ SPDX ids on owned repos |
| 100+ merged PRs to repos you don't own (12 mo) | ✅ Search API total count, bounded sample evidence links |
| 20+ unique external contributors with merged PRs (12 mo) on one repo | ✅ Paginated closed-PR crawl of top repos, owner/bots excluded |
| 500+ dependent repos / 100+ dependent packages | ✅ ecosyste.ms per package, deps.dev cross-check |
| 200,000+ combined monthly downloads | ✅ npm, PyPI (pypistats), crates.io; RubyGems monthly is `UNKNOWN` (no public monthly API) |
| OpenSSF criticality ≥ 0.4 | ❔ No per-repo API exists — `UNKNOWN` with dataset link; Scorecard shown as a separate signal |
| Recognised foundation/language core contributor | ❔ Self-declare with roster link |

**OpenAI — Codex for Open Source** publishes no numeric threshold, so the
tool reports indicative signals only: maintainer activity, adoption
(stars/forks/followers/downloads/dependents), and maintenance evidence
(releases, PR reviews, recent activity). Selection is discretionary.

Honesty rules: fork metrics are excluded from owned-repository adoption; truncated pagination and
incomplete search results are floors, not exact counts; a failed lookup is
`UNKNOWN`, not zero.

## Example output

From a synthetic fixture profile (see [`examples/`](examples/) for full
text/JSON/Markdown/draft samples):

```
OSS eligibility check — @example-maintainer (2026-12-30)

Account age: 7.75y · Public repos: 14 · Stars: 320 · Forks: 41 · Followers: 128
Combined monthly downloads: 84,500 across 1 package(s)

Anthropic — Claude for Open Source (6 months Claude Ultra):
  ✅ PASS  GitHub account ≥ 2 years (100% of bar)
  ❌ FAIL  100+ merged PRs to repos you don't own (12 mo) (37% of bar)
         37 merged external PRs in last 12 months
         Gap: 63 more merged external PRs needed
  ❌ FAIL  20+ unique external contributors … (70% of bar)
         Gap: 6 more unique external contributors on a single repo needed
  ❔ UNKNOWN  OpenSSF criticality score ≥ 0.4 …
```

## Use in GitHub Actions

Track progress monthly, keep the JSON as an artifact, and optionally fail
until a scale bar is met:

```yaml
name: OSS eligibility
on:
  schedule: [{ cron: "0 9 1 * *" }]
  workflow_dispatch:
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: Ajayprakashk7/oss-eligibility-check@main
        id: eligibility
        with:
          packages: "npm:my-lib pypi:my_lib"
          # require-eligible: "true"   # uncomment to fail until a bar is met
      - uses: actions/upload-artifact@v4
        with:
          name: eligibility-report
          path: ${{ steps.eligibility.outputs.report-path }}
```

## Library use

```ts
import { collectProfile, evaluate, formatReport } from "oss-eligibility-check";

const report = evaluate(await collectProfile("torvalds", {
  token: process.env.GITHUB_TOKEN,
  packages: ["npm:my-lib"],
}));
console.log(formatReport(report));
console.log(report.anthropic.scaleBarMet);
```

## Disclaimer

Unofficial, community tool — not affiliated with Anthropic or OpenAI.
Program terms change; always confirm on the official pages before applying.
Meeting a measured bar does not guarantee acceptance, and this tool will
never help inflate metrics: apply only on truthful evidence.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Start with a [good first issue](https://github.com/Ajayprakashk7/oss-eligibility-check/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22);
new registries and output formats are welcome under the honesty rules.

## License

[MIT](LICENSE)


Report-level integrity: package and dependent signals are rechecked against the
observed owned non-fork, non-archived GitHub repositories even when calling
`evaluate(ProfileData)` directly. Conflicting duplicate evidence, malformed
counts and orphan dependent metrics are excluded. PyPI source attribution
does not infer ownership from arbitrary funding/issues links; stale or
invalid crates.io download series are UNKNOWN. Public registry metadata is a
source association, not evidence of legal ownership, independently verified
publisher identity, or grant acceptance. Review each evidence URL before using
numbers in an application.
