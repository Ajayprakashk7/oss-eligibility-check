import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, formatReport, formatMarkdown } from "../dist/index.js";
import { NOW, profileData, pkg, repo } from "./helpers.mjs";

const byId = (r) => Object.fromEntries(r.anthropic.checks.map((c) => [c.id, c]));

test("small profile: general bars pass, scale bars fail/unknown, forks excluded", () => {
  const r = evaluate(profileData(), NOW);
  const checks = byId(r);
  assert.equal(checks["github-age"].verdict, "PASS");
  assert.equal(checks["recent-activity"].verdict, "PASS");
  assert.equal(checks["osi-license"].verdict, "PASS");
  assert.equal(checks["external-prs"].verdict, "FAIL");
  assert.equal(checks["contributors"].verdict, "FAIL");
  assert.equal(checks["downloads"].verdict, "UNKNOWN"); // no packages measured
  assert.equal(checks["dependents"].verdict, "UNKNOWN");
  assert.equal(checks["openssf"].verdict, "UNKNOWN");
  assert.equal(r.anthropic.scaleBarMet, false);
  assert.equal(r.anthropic.generalRequirementsMet, true);
  assert.equal(r.summary.totalStars, 10); // fork stars must not count
  assert.match(checks["external-prs"].gap, /98 more/);
  assert.ok(checks["external-prs"].action.length > 10);
  assert.match(formatReport(r), /UNKNOWN/);
  assert.match(formatMarkdown(r), /\| Verdict \| Bar \|/);
});

test("100 external merged PRs meets a scale bar", () => {
  const r = evaluate(profileData({
    externalPrs: { count: 100, incomplete: false, sampleUrls: [] },
  }), NOW);
  assert.equal(byId(r)["external-prs"].verdict, "PASS");
  assert.equal(r.anthropic.scaleBarMet, true);
});

test("search failure is UNKNOWN, never guessed as zero", () => {
  const r = evaluate(profileData({
    externalPrs: { count: null, incomplete: false, sampleUrls: [], error: "rate limited (HTTP 403)" },
  }), NOW);
  assert.equal(byId(r)["external-prs"].verdict, "UNKNOWN");
  assert.equal(r.summary.externalMergedPrs12mo, null);
});

test("incomplete search below bar is UNKNOWN (floor), above bar is PASS", () => {
  const below = evaluate(profileData({
    externalPrs: { count: 50, incomplete: true, sampleUrls: [] },
  }), NOW);
  assert.equal(byId(below)["external-prs"].verdict, "UNKNOWN");
  const above = evaluate(profileData({
    externalPrs: { count: 150, incomplete: true, sampleUrls: [] },
  }), NOW);
  assert.equal(byId(above)["external-prs"].verdict, "PASS");
});

test("20 unique external contributors on one repo passes", () => {
  const r = evaluate(profileData({
    repoContributors: [{
      fullName: "example/tool", uniqueExternal: 20,
      contributors: Array.from({ length: 20 }, (_, i) => `user${i}`),
      mergedPrs12mo: 40, truncated: false,
    }],
  }), NOW);
  assert.equal(byId(r)["contributors"].verdict, "PASS");
  assert.equal(r.anthropic.scaleBarMet, true);
});

test("truncated contributor crawl below bar is UNKNOWN, not FAIL", () => {
  const r = evaluate(profileData({
    repoContributors: [{
      fullName: "example/tool", uniqueExternal: 5, contributors: [],
      mergedPrs12mo: 900, truncated: true,
    }],
  }), NOW);
  assert.equal(byId(r)["contributors"].verdict, "UNKNOWN");
});

test("downloads aggregate across registries vs 200k bar", () => {
  const packages = [
    pkg({ monthlyDownloads: 150_000 }),
    pkg({ registry: "pypi", name: "tool", monthlyDownloads: 60_000, evidenceUrl: "https://pypi.org/project/tool/" }),
  ];
  const r = evaluate(profileData({ packages }), NOW);
  assert.equal(r.summary.combinedMonthlyDownloads, 210_000);
  assert.equal(byId(r)["downloads"].verdict, "PASS");
});

test("downloads with an unmeasured package below bar is UNKNOWN (floor)", () => {
  const packages = [
    pkg({ monthlyDownloads: 1000 }),
    pkg({ registry: "rubygems", name: "tool", monthlyDownloads: null, totalDownloads: 999_999 }),
  ];
  const r = evaluate(profileData({ packages }), NOW);
  assert.equal(byId(r)["downloads"].verdict, "UNKNOWN");
  assert.match(byId(r)["downloads"].detail, /excluded \(floor\)/);
});

test("dependents: single package over bar passes; combined-only is UNKNOWN", () => {
  const pass = evaluate(profileData({
    packages: [pkg()],
    dependents: [{
      registry: "npm", name: "tool", dependentRepos: 600, dependentPackages: 10,
      depsDevDependentPackages: 12, evidenceUrl: "https://github.com/example/tool/network/dependents",
    }],
  }), NOW);
  assert.equal(byId(pass)["dependents"].verdict, "PASS");

  const combinedOnly = evaluate(profileData({
    packages: [pkg(), pkg({ name: "tool2" })],
    dependents: [
      { registry: "npm", name: "tool", dependentRepos: 300, dependentPackages: 10, depsDevDependentPackages: null, evidenceUrl: "x" },
      { registry: "npm", name: "tool2", dependentRepos: 300, dependentPackages: 10, depsDevDependentPackages: null, evidenceUrl: "y" },
    ],
  }), NOW);
  assert.equal(byId(combinedOnly)["dependents"].verdict, "UNKNOWN");
});

test("young account, stale activity, no licence fail general requirements", () => {
  const r = evaluate(profileData({
    user: {
      login: "newbie", name: null, created_at: "2026-06-01T00:00:00Z",
      public_repos: 1, followers: 0, following: 0, html_url: "https://github.com/newbie",
    },
    repos: [repo({ license: null, pushed_at: "2026-01-01T00:00:00Z" })],
    lastPublicEventAt: "2026-01-01T00:00:00Z",
  }), NOW);
  const checks = byId(r);
  assert.equal(checks["github-age"].verdict, "FAIL");
  assert.match(checks["github-age"].gap, /reaches 2 years on 2028/);
  assert.equal(checks["recent-activity"].verdict, "FAIL");
  assert.equal(checks["osi-license"].verdict, "FAIL");
  assert.equal(r.anthropic.generalRequirementsMet, false);
});

test("scorecard is reported as signal, never as criticality PASS", () => {
  const r = evaluate(profileData({
    scorecard: { fullName: "example/tool", score: 8.1, date: "2026-12-01" },
  }), NOW);
  assert.equal(byId(r)["openssf"].verdict, "UNKNOWN");
  assert.match(byId(r)["openssf"].detail, /Scorecard.*8\.1\/10/);
  assert.match(byId(r)["openssf"].detail, /not the criticality score/);
});

test("openai signals include releases and reviews", () => {
  const r = evaluate(profileData(), NOW);
  const maintenance = r.openai.checks.find((c) => c.id === "maintenance-evidence");
  assert.equal(maintenance.verdict, "PASS");
  assert.match(maintenance.detail, /2 release\(s\)/);
  assert.match(maintenance.detail, /3 PR\(s\) reviewed/);
});

test("public evaluator never credits unlinked, conflicting or duplicate package metrics", () => {
  const data=profileData({packages:[
    pkg({name:"foreign",repoFullName:null,monthlyDownloads:999999}),
    pkg({name:"also-foreign",repoFullName:"foreign/tool",monthlyDownloads:999999}),
    pkg({registry:"pypi",name:"my_pkg",monthlyDownloads:150000}),
    pkg({registry:"pypi",name:"my-pkg",monthlyDownloads:150000}),
    pkg({name:"bad-counter",monthlyDownloads:-2}),
    pkg({name:"conflict",monthlyDownloads:250000}),
    pkg({name:"conflict",monthlyDownloads:1}),
  ],dependents:[
    {registry:"npm",name:"foreign",dependentRepos:999,dependentPackages:999,depsDevDependentPackages:null,evidenceUrl:"synthetic"},
    {registry:"npm",name:"orphan",dependentRepos:999,dependentPackages:999,depsDevDependentPackages:null,evidenceUrl:"synthetic"}
  ]});
  const report=evaluate(data,NOW);
  assert.equal(report.summary.combinedMonthlyDownloads,150000);
  assert.equal(byId(report).downloads.verdict,"UNKNOWN");
  assert.equal(byId(report).dependents.verdict,"UNKNOWN");
  assert.equal(report.packages.find(p=>p.name==="foreign").monthlyDownloads,null);
  assert.ok(report.dependents.every(d=>d.dependentRepos===null));
});

test("invalid or foreign contributor metrics cannot pass and overflowing totals remain unknown",()=>{
  const r=evaluate(profileData({packages:[
    pkg({name:"one",monthlyDownloads:Number.MAX_SAFE_INTEGER}),
    pkg({name:"two",monthlyDownloads:Number.MAX_SAFE_INTEGER})
  ],repoContributors:[{fullName:"foreign/tool",uniqueExternal:900,contributors:["synthetic"],mergedPrs12mo:900,truncated:false}]}),NOW);
  assert.equal(byId(r).contributors.verdict,"UNKNOWN");
  assert.equal(byId(r).downloads.verdict,"UNKNOWN");
  assert.equal(r.summary.combinedMonthlyDownloads,null);
});
