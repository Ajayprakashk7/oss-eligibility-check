# Examples

- `sample-report.txt` / `sample-report.md` / `sample-report.json` — full
  report for a **synthetic fixture profile** (`example-maintainer`), generated
  offline by `generate-fixture-example.mjs`. Numbers are illustrative.
- `sample-application-draft.md` — the `--application-draft` output for the
  same fixture.
- `generate-fixture-example.mjs` — regenerate the samples after changing
  report formatting: `npm run build && node examples/generate-fixture-example.mjs`

For a real report on a real profile:

```bash
node dist/cli.js <github-username>
node dist/cli.js <github-username> --json --output report.json
node dist/cli.js <github-username> --watch report.json   # later: progress diff
```

Unauthenticated GitHub API calls are limited to 60/hour per IP; set
`GITHUB_TOKEN` (any read-only token) to raise the limit.
