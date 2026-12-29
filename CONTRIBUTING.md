# Contributing

Thanks for helping! This is a zero-runtime-dependency TypeScript CLI + library
that measures open-source maintainers against published program bars —
honestly, including what it cannot know.

## Setup

```bash
git clone https://github.com/Ajayprakashk7/oss-eligibility-check.git
cd oss-eligibility-check
npm install        # dev dependencies only (TypeScript)
npm test           # builds dist/, then runs node:test suites (mocked fetch, no network)
npm run typecheck
node dist/cli.js <github-username>
```

Node ≥ 20 to run; Node ≥ 22 also lets you run the source directly:
`npm run check -- <github-username>`.

## Ground rules

- **Honesty first.** Anything a public API cannot prove is `UNKNOWN` with a
  manual-verification link — never inferred as PASS/FAIL, never guessed as
  zero. Rate limits, truncated pagination, and missing registry data produce
  floors/`UNKNOWN`, and the report says so.
- **No claiming other people's work.** Package discovery counts a package
  only when registry metadata points back at the user's repo. Forks never
  count toward adoption numbers. Bots and the owner never count as external
  contributors.
- **Zero runtime dependencies.** Dev dependencies only.
- **Tests must not hit the network.** Every behaviour change needs a test in
  `test/` with mocked fetch/fixtures covering the new path, including its
  failure mode.
- **Program facts stay sourced.** When you change a bar or threshold, link
  the official Anthropic/OpenAI page in your PR description.
- **No gaming.** This tool measures eligibility; it must never help inflate
  stars, downloads, contributors, or PR counts.

## Good first issues

Look for issues labelled [`good first issue`](https://github.com/Ajayprakashk7/oss-eligibility-check/labels/good%20first%20issue)
and [`help wanted`](https://github.com/Ajayprakashk7/oss-eligibility-check/labels/help%20wanted).
Typical starter-sized work:

- Add a registry (e.g. NuGet, Maven Central, Go modules) following the
  pattern in `src/registries.ts`, with metadata-verified discovery + tests.
- Improve a `next action` message or gap calculation in `src/report.ts`.
- Add an output format or a `--watch` comparison field.
- Documentation fixes and example reports for other ecosystems.

New contributors are welcome — open an issue first if the change is large,
and expect a review focused on the honesty rules above.
