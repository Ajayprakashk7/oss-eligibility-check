import { test } from "node:test";
import assert from "node:assert/strict";
import { collectProfile, evaluate } from "../dist/index.js";
import { NOW, mockFetch, repo } from "./helpers.mjs";

const user = {
  login: "example", name: "Example", created_at: "2021-03-04T00:00:00Z",
  public_repos: 1, followers: 5, following: 1, html_url: "https://github.com/example",
};

function pr(login, mergedAt, type = "User") {
  return { merged_at: mergedAt, updated_at: mergedAt, user: { login, type } };
}

test("collect: contributors exclude owner and bots, count unique externals", async () => {
  const fetchFn = mockFetch([
    ["/users/example/repos", 200, [repo()]],
    ["/users/example/events", 200, [{ created_at: "2026-12-29T00:00:00Z" }]],
    [/search\/issues.*q=author/, 200, { total_count: 2, incomplete_results: false, items: [{ html_url: "https://github.com/o/r/pull/1" }] }],
    [/search\/issues.*reviewed-by/, 200, { total_count: 7, items: [] }],
    ["/pulls?state=closed", 200, [
      pr("alice", "2026-12-01T00:00:00Z"),
      pr("alice", "2026-11-01T00:00:00Z"), // duplicate contributor
      pr("bob", "2026-10-01T00:00:00Z"),
      pr("example", "2026-12-02T00:00:00Z"), // owner excluded
      pr("dependabot[bot]", "2026-12-03T00:00:00Z", "Bot"), // bot excluded
      pr("renovate", "2026-12-04T00:00:00Z"), // known bot login excluded
      pr("carol", "2024-01-01T00:00:00Z"), // outside 12mo window
      { merged_at: null, updated_at: "2026-12-05T00:00:00Z", user: { login: "dave", type: "User" } }, // unmerged
    ]],
    ["/releases?per_page=100", 200, [
      { published_at: "2026-12-01T00:00:00Z", draft: false },
      { published_at: "2024-01-01T00:00:00Z", draft: false },
      { published_at: "2026-12-10T00:00:00Z", draft: true },
    ]],
    ["/users/example", 200, user],
  ]);
  const data = await collectProfile("example", { fetchFn, now: NOW, discover: false });
  assert.equal(data.repoContributors[0].uniqueExternal, 2);
  assert.deepEqual(data.repoContributors[0].contributors, ["alice", "bob"]);
  assert.equal(data.repoContributors[0].mergedPrs12mo, 6);
  assert.equal(data.externalPrs.count, 2);
  assert.equal(data.reviews12mo, 7);
  assert.equal(data.repoReleases[0].releases12mo, 1);
});

test("collect: contributor pagination stops at window, truncates at cap", async () => {
  const page = Array.from({ length: 100 }, (_, i) =>
    pr(`user${i}`, "2026-12-01T00:00:00Z"));
  const fetchFn = mockFetch([
    ["/users/example/repos", 200, [repo()]],
    ["/users/example/events", 200, []],
    ["/search/issues", 200, { total_count: 0, items: [] }],
    ["/pulls?state=closed", 200, page], // every page full, never older than window
    ["/releases", 200, []],
    ["/users/example", 200, user],
  ]);
  const data = await collectProfile("example", {
    fetchFn, now: NOW, discover: false, maxPrPages: 2,
  });
  assert.equal(data.repoContributors[0].truncated, true);
  assert.equal(data.repoContributors[0].uniqueExternal, 100);
  const pullCalls = fetchFn.calls.filter((u) => u.includes("/pulls?")).length;
  assert.equal(pullCalls, 2);
});

test("collect: rate-limited search yields UNKNOWN, not zero, with warning", async () => {
  const fetchFn = mockFetch([
    ["/users/example/repos", 200, [repo()]],
    ["/users/example/events", 200, []],
    ["/search/issues", 403, { message: "rate limit" }],
    ["/pulls?state=closed", 200, []],
    ["/releases", 200, []],
    ["/users/example", 200, user],
  ]);
  const data = await collectProfile("example", { fetchFn, now: NOW, discover: false });
  assert.equal(data.externalPrs.count, null);
  assert.equal(data.reviews12mo, null);
  assert.ok(data.warnings.some((w) => /search failed/.test(w)));
  const r = evaluate(data, NOW);
  assert.equal(r.anthropic.checks.find((c) => c.id === "external-prs").verdict, "UNKNOWN");
});

test("collect: unknown user throws a clear error", async () => {
  const fetchFn = mockFetch([["/users/ghost", 404, { message: "Not Found" }]]);
  await assert.rejects(
    () => collectProfile("ghost", { fetchFn, now: NOW }),
    /user not found/,
  );
});

test("collect: repo pagination beyond 100 repos", async () => {
  const page1 = Array.from({ length: 100 }, (_, i) =>
    repo({ name: `r${i}`, full_name: `example/r${i}`, stargazers_count: i }));
  const page2 = [repo({ name: "last", full_name: "example/last", stargazers_count: 999 })];
  const fetchFn = mockFetch([
    [/repos\?per_page=100&page=1/, 200, page1],
    [/repos\?per_page=100&page=2/, 200, page2],
    ["/users/example/events", 200, []],
    ["/search/issues", 200, { total_count: 0, items: [] }],
    ["/pulls?state=closed", 200, []],
    ["/releases", 200, []],
    ["/users/example", 200, user],
  ]);
  const data = await collectProfile("example", { fetchFn, now: NOW, discover: false, topRepos: 1 });
  assert.equal(data.repos.length, 101);
  assert.equal(data.repoContributors[0].fullName, "example/last"); // most stars first
});

test("external merged count uses one bounded Search API response, even for many PRs", async () => {
  const names=Array.from({length:100},(_,i)=>({html_url:`https://github.com/other/tool/pull/${i+1}`}));
  const fetchFn=mockFetch([
    ["/users/example/repos",200,[repo()]],
    ["/users/example/events",200,[]],
    [/search\/issues.*q=author/,200,{total_count:1000,incomplete_results:false,items:names}],
    [/search\/issues.*reviewed-by/,200,{total_count:0,items:[]}],
    ["/pulls?state=closed",200,[]],["/releases",200,[]],["/users/example",200,user],
  ]);
  const data=await collectProfile("example",{fetchFn,now:NOW,discover:false});
  assert.equal(data.externalPrs.count,1000);
  assert.equal(data.externalPrs.sampleUrls.length,5);
  assert.equal(fetchFn.calls.filter(u=>u.includes("q=author")).length,1);
});
