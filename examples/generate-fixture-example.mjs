// Generates the sample outputs in this folder from a synthetic fixture
// profile (no network). The numbers are illustrative, NOT a real person.
// To generate a real report: node dist/cli.js <github-username>
import { writeFileSync } from "node:fs";
import { evaluate, formatReport, formatMarkdown, applicationDraft } from "../dist/index.js";

const now = new Date("2026-12-30T00:00:00Z");
const repo = {
  name: "widget", full_name: "example-maintainer/widget",
  owner: { login: "example-maintainer" },
  html_url: "https://github.com/example-maintainer/widget",
  description: "A small widget library", fork: false, archived: false,
  stargazers_count: 320, forks_count: 41, open_issues_count: 6,
  pushed_at: "2026-12-28T00:00:00Z", created_at: "2022-05-01T00:00:00Z",
  license: { spdx_id: "MIT", name: "MIT License" }, language: "TypeScript",
};
const data = {
  user: {
    login: "example-maintainer", name: "Example Maintainer",
    created_at: "2019-04-01T00:00:00Z", public_repos: 14,
    followers: 128, following: 40,
    html_url: "https://github.com/example-maintainer",
  },
  repos: [repo],
  lastPublicEventAt: "2026-12-29T00:00:00Z",
  externalPrs: { count: 37, incomplete: false, sampleUrls: ["https://github.com/other/project/pull/123"] },
  reviews12mo: 58,
  repoContributors: [{
    fullName: "example-maintainer/widget", uniqueExternal: 14,
    contributors: Array.from({ length: 14 }, (_, i) => `contributor${i + 1}`),
    mergedPrs12mo: 63, truncated: false,
  }],
  repoReleases: [{ fullName: "example-maintainer/widget", releases12mo: 9, latestReleaseAt: "2026-12-15T00:00:00Z" }],
  packages: [{
    registry: "npm", name: "widget", source: "discovered",
    repoFullName: "example-maintainer/widget", version: "3.2.0",
    monthlyDownloads: 84500, totalDownloads: null,
    evidenceUrl: "https://www.npmjs.com/package/widget",
    note: "npm last-month (fixture)",
  }],
  dependents: [{
    registry: "npm", name: "widget", dependentRepos: 210, dependentPackages: 34,
    depsDevDependentPackages: 31,
    evidenceUrl: "https://github.com/example-maintainer/widget/network/dependents",
  }],
  scorecard: { fullName: "example-maintainer/widget", score: 7.4, date: "2026-12-20" },
  warnings: [],
};

const report = evaluate(data, now);
const banner = "SAMPLE OUTPUT from a synthetic fixture profile (examples/generate-fixture-example.mjs).\nNumbers are illustrative, not a real person. Run the CLI for a real report.\n\n";
writeFileSync(new URL("./sample-report.txt", import.meta.url), banner + formatReport(report) + "\n");
writeFileSync(new URL("./sample-report.md", import.meta.url), "<!-- SAMPLE from synthetic fixture; see generate-fixture-example.mjs -->\n\n" + formatMarkdown(report) + "\n");
writeFileSync(new URL("./sample-report.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
writeFileSync(new URL("./sample-application-draft.md", import.meta.url), "<!-- SAMPLE from synthetic fixture; see generate-fixture-example.mjs -->\n\n" + applicationDraft(report) + "\n");
console.log("wrote sample-report.txt/.md/.json and sample-application-draft.md");
