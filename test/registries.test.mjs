import { test } from "node:test";
import assert from "node:assert/strict";
import { collectProfile, evaluate, parsePackageSpec } from "../dist/index.js";
import { NOW, mockFetch, repo } from "./helpers.mjs";

const user = {
  login: "example", name: "Example", created_at: "2021-03-04T00:00:00Z",
  public_repos: 1, followers: 5, following: 1, html_url: "https://github.com/example",
};

const githubRoutes = [
  ["/users/example/repos", 200, [repo()]],
  ["/users/example/events", 200, [{ created_at: "2026-12-29T00:00:00Z" }]],
  ["/search/issues", 200, { total_count: 0, items: [] }],
  ["/pulls?state=closed", 200, []],
  ["/releases", 200, []],
  ["/users/example", 200, user],
];

test("parsePackageSpec validates registry:name", () => {
  assert.deepEqual(parsePackageSpec("npm:my-lib"), { registry: "npm", name: "my-lib" });
  assert.deepEqual(parsePackageSpec("PyPI:my_lib"), { registry: "pypi", name: "my_lib" });
  assert.throws(() => parsePackageSpec("my-lib"), /Invalid --package/);
  assert.throws(() => parsePackageSpec("maven:foo"), /Invalid --package/);
});

test("discovery counts only packages whose metadata points at the repo", async () => {
  const fetchFn = mockFetch([
    // npm "tool" belongs to someone else — must not be claimed
    ["registry.npmjs.org/tool", 200, {
      "dist-tags": { latest: "9.9.9" },
      repository: { url: "git+https://github.com/someone-else/tool.git" },
    }],
    // pypi "tool" is ours
    ["pypi.org/pypi/tool/json", 200, {
      info: { version: "1.2.3", home_page: "https://github.com/example/tool", project_urls: {} },
    }],
    ["pypistats.org/api/packages/tool/recent", 200, { data: { last_month: 4242 } }],
    ["packages.ecosyste.ms/api/v1/registries/pypi.org/packages/tool", 200, {
      dependent_repos_count: 12, dependent_packages_count: 3,
    }],
    ["api.deps.dev", 200, { dependentCount: 4, directDependentCount: 3, indirectDependentCount: 1 }],
    ...githubRoutes,
  ]);
  const data = await collectProfile("example", { fetchFn, now: NOW });
  assert.equal(data.packages.length, 1);
  assert.equal(data.packages[0].registry, "pypi");
  assert.equal(data.packages[0].monthlyDownloads, 4242);
  assert.equal(data.packages[0].source, "discovered");
  assert.equal(fetchFn.calls.filter(u=>u.includes("pypi.org/pypi/tool/json")).length,1);
  assert.ok(data.warnings.some((w) => /not counted/.test(w)));
  assert.equal(data.dependents[0].dependentRepos, 12);
  assert.equal(data.dependents[0].depsDevDependentPackages, 4);
});

test("explicit packages: npm, crates daily-sum, rubygems monthly UNKNOWN", async () => {
  const fetchFn = mockFetch([
    ["registry.npmjs.org/my-lib", 200, { "dist-tags": { latest: "2.0.0" }, repository: { url: "https://github.com/example/my-lib" } }],
    ["api.npmjs.org/downloads/point/last-month/my-lib", 200, { downloads: 5000, start: "2026-11-29", end: "2026-12-28" }],
    ["crates.io/api/v1/crates/my-lib/downloads", 200, {
      version_downloads: [
        { date: "2026-12-28", downloads: 100 },
        { date: "2026-12-01", downloads: 50 },
        { date: "2026-10-01", downloads: 9999 }, // outside 30-day window
      ],
      meta: { extra_downloads: [{ date: "2026-12-28", downloads: 7 }] },
    }],
    ["crates.io/api/v1/crates/my-lib", 200, {
      crate: { max_stable_version: "0.3.0", repository: "https://github.com/example/my-lib", downloads: 123456 },
    }],
    ["rubygems.org/api/v1/gems/my-gem.json", 200, {
      version: "1.0.0", downloads: 777000, source_code_uri: "https://github.com/example/my-gem",
    }],
    ["packages.ecosyste.ms", 404, {}],
    ["api.deps.dev", 404, {}],
    ["/users/example/repos",200,[repo({name:"my-lib",full_name:"example/my-lib"}),repo({name:"my-gem",full_name:"example/my-gem"})]],
    ...githubRoutes,
  ]);
  const data = await collectProfile("example", {
    fetchFn, now: NOW, discover: false,
    packages: ["npm:my-lib", "crates:my-lib", "rubygems:my-gem"],
  });
  const byReg = Object.fromEntries(data.packages.map((p) => [p.registry, p]));
  assert.equal(byReg.npm.monthlyDownloads, 5000);
  assert.equal(byReg.crates.monthlyDownloads, 157); // 100 + 50 + 7, old day excluded
  assert.equal(byReg.crates.totalDownloads, 123456);
  assert.equal(byReg.rubygems.monthlyDownloads, null); // no monthly API — UNKNOWN
  assert.equal(byReg.rubygems.totalDownloads, 777000);
  assert.match(byReg.rubygems.note, /no public monthly/);
  assert.ok(data.packages.every((p) => p.source === "explicit"));
});

test("explicit package that does not exist is reported, not dropped silently", async () => {
  const fetchFn = mockFetch([...githubRoutes]);
  const data = await collectProfile("example", {
    fetchFn, now: NOW, discover: false, packages: ["npm:does-not-exist-xyz"],
  });
  assert.equal(data.packages.length, 1);
  assert.equal(data.packages[0].monthlyDownloads, null);
  assert.match(data.packages[0].error, /not found/);
});

test("registry outage yields UNKNOWN downloads with error, no crash", async () => {
  const fetchFn = mockFetch([
    ["registry.npmjs.org/my-lib", 200, { "dist-tags": { latest: "1.0.0" }, repository: null }],
    ["api.npmjs.org", 500, {}],
    ["packages.ecosyste.ms", 500, {}],
    ...githubRoutes,
  ]);
  const data = await collectProfile("example", {
    fetchFn, now: NOW, discover: false, packages: ["npm:my-lib"],
  });
  assert.equal(data.packages[0].monthlyDownloads, null);
  assert.ok(data.packages[0].error);
  assert.equal(data.dependents[0].dependentRepos, null);
});

test("explicit package cannot credit another maintainer's adoption", async () => {
  const fetchFn = mockFetch([
    ["registry.npmjs.org/foreign", 200, {"dist-tags":{latest:"1.0.0"}, repository:{url:"https://github.com/another-owner/foreign"}}],
    ["api.npmjs.org/downloads", 200, {downloads:900000}],
    ["packages.ecosyste.ms", 200, {dependent_repos_count:9000,dependent_packages_count:9000}],
    ...githubRoutes,
  ]);
  const data = await collectProfile("example", {fetchFn,now:NOW,discover:false,packages:["npm:foreign"]});
  assert.equal(data.packages[0].monthlyDownloads,null);
  assert.equal(data.dependents[0].dependentRepos,null);
  assert.equal(data.packages[0].repoFullName,null);
  assert.match(data.packages[0].error,/unverified/i);
  const report=evaluate(data,NOW);
  assert.equal(report.anthropic.checks.find(x=>x.id==="downloads").verdict,"UNKNOWN");
  assert.equal(report.anthropic.checks.find(x=>x.id==="dependents").verdict,"UNKNOWN");
  assert.ok(!fetchFn.calls.some(u=>u.includes("api.npmjs.org/downloads")||u.includes("packages.ecosyste.ms")));
});

test("lookalike registry source URL does not verify a GitHub repository", async () => {
  const fetchFn = mockFetch([
    ["registry.npmjs.org/tool",200,{"dist-tags":{latest:"1.0.0"},repository:{url:"https://other.invalid/github.com/example/tool"}}],
    ["api.npmjs.org/downloads",200,{downloads:900000}], ...githubRoutes,
  ]);
  const data=await collectProfile("example",{fetchFn,now:NOW,packages:["npm:tool"],discover:false});
  assert.equal(data.packages[0].monthlyDownloads,null);
  assert.equal(data.packages[0].repoFullName,null);
});

test("explicit PyPI normalized aliases count a verified owned package once", async () => {
  const fetchFn=mockFetch([
    ["pypi.org/pypi/",200,{info:{version:"1.0.0",home_page:"https://github.com/example/tool"}}],
    ["pypistats.org",200,{data:{last_month:180000}}],
    ...githubRoutes,
  ]);
  const data=await collectProfile("example",{fetchFn,now:NOW,discover:false,packages:["pypi:my_pkg","pypi:my-pkg","pypi:MY.PKG"]});
  assert.equal(data.packages.length,1);
  assert.equal(data.packages[0].repoFullName,"example/tool");
  assert.equal(data.packages[0].monthlyDownloads,180000);
  assert.equal(fetchFn.calls.filter(u=>u.includes("pypistats.org")).length,1);
});

test("arbitrary PyPI funding URL cannot attribute downloads to an owned repo",async()=>{
  const fetchFn=mockFetch([
    ["pypi.org/pypi/foreign/json",200,{info:{version:"1",project_urls:{Funding:"https://github.com/example/tool"}}}],
    ["pypistats.org",200,{data:{last_month:999999}}],...githubRoutes
  ]);
  const data=await collectProfile("example",{fetchFn,now:NOW,discover:false,packages:["pypi:foreign"]});
  assert.equal(data.packages[0].monthlyDownloads,null);
  assert.ok(!fetchFn.calls.some(u=>u.includes("pypistats.org")));
});
