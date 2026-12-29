import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { applicationDraft, diffReports, evaluate, formatWatchDiff } from "../dist/index.js";
import { NOW, profileData, pkg } from "./helpers.mjs";

test("application draft uses only measured evidence, TODOs for the rest", () => {
  const r = evaluate(profileData({
    packages: [pkg({ monthlyDownloads: 12_345 })],
    dependents: [{
      registry: "npm", name: "tool", dependentRepos: 42, dependentPackages: 5,
      depsDevDependentPackages: null, evidenceUrl: "https://github.com/example/tool/network/dependents",
    }],
  }), NOW);
  const draft = applicationDraft(r);
  assert.match(draft, /example\/tool/);
  assert.match(draft, /12,345 combined monthly downloads/);
  assert.match(draft, /42 dependent repositories/);
  assert.match(draft, /\[TODO: describe concretely/);
  assert.match(draft, /do not yet meet a published numeric bar/);
  assert.doesNotMatch(draft, /millions of users|industry-leading|widely adopted/i);
});

test("application draft states met bar when measured", () => {
  const r = evaluate(profileData({
    externalPrs: { count: 120, incomplete: false, sampleUrls: [] },
  }), NOW);
  const draft = applicationDraft(r);
  assert.match(draft, /I meet:/);
  assert.match(draft, /120 merged external PRs/);
});

test("watch diff reports deltas and verdict changes", () => {
  const before = evaluate(profileData(), new Date("2026-11-30T00:00:00Z"));
  const after = evaluate(profileData({
    externalPrs: { count: 100, incomplete: false, sampleUrls: [] },
    packages: [pkg({ monthlyDownloads: 5000 })],
  }), NOW);
  const diff = diffReports(before, after);
  assert.ok(diff.changes.some((c) => /External merged PRs.*2 → 100 \(\+98\)/.test(c)));
  assert.ok(diff.verdictChanges.some((v) => v.id === "external-prs" && v.from === "FAIL" && v.to === "PASS"));
  assert.equal(diff.scaleBarMetBefore, false);
  assert.equal(diff.scaleBarMetNow, true);
  assert.match(formatWatchDiff(diff), /scale bar is now met/);
});

test("watch diff refuses different users and handles no change", () => {
  const a = evaluate(profileData(), NOW);
  const b = evaluate(profileData({
    user: { ...profileData().user, login: "someone-else" },
  }), NOW);
  assert.throws(() => diffReports(a, b), /refusing to diff/);
  const same = diffReports(a, evaluate(profileData(), NOW));
  assert.match(formatWatchDiff(same), /No measurable change/);
});

test("CLI --help, --version, usage errors and exit codes", () => {
  const run = (args) => {
    try {
      const stdout = execFileSync("node", ["dist/cli.js", ...args], { encoding: "utf8" });
      return { code: 0, stdout };
    } catch (err) {
      return { code: err.status, stdout: String(err.stdout ?? ""), stderr: String(err.stderr ?? "") };
    }
  };
  assert.equal(run(["--help"]).code, 0);
  assert.match(run(["--help"]).stdout, /Exit codes:/);
  assert.match(run(["--version"]).stdout, /1\.0\.0/);
  assert.equal(run([]).code, 1);
  assert.equal(run(["--bogus"]).code, 1);
  assert.equal(run(["bad--username!!"]).code, 1);
  assert.equal(run(["example", "--json", "--markdown"]).code, 1);
  assert.equal(run(["example", "--package", "nope"]).code, 1); // invalid spec, before network? collect throws after user fetch — may hit network
});
