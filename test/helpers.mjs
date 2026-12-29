export const NOW = new Date("2026-12-30T00:00:00Z");

export function repo(overrides = {}) {
  return {
    name: "tool", full_name: "example/tool", owner: { login: "example" },
    html_url: "https://github.com/example/tool", description: "A tool",
    fork: false, archived: false, stargazers_count: 10, forks_count: 2,
    open_issues_count: 1, pushed_at: "2026-12-22T00:00:00Z",
    created_at: "2024-01-01T00:00:00Z",
    license: { spdx_id: "MIT", name: "MIT License" }, language: "TypeScript",
    ...overrides,
  };
}

export function profileData(overrides = {}) {
  return {
    user: {
      login: "example", name: "Example", created_at: "2021-03-04T00:00:00Z",
      public_repos: 2, followers: 5, following: 1,
      html_url: "https://github.com/example",
    },
    repos: [
      repo(),
      repo({
        name: "forked", full_name: "example/forked", fork: true,
        stargazers_count: 500, forks_count: 500,
        license: { spdx_id: "Apache-2.0", name: "Apache" },
      }),
    ],
    lastPublicEventAt: "2026-12-29T00:00:00Z",
    externalPrs: { count: 2, incomplete: false, sampleUrls: ["https://github.com/other/repo/pull/1"] },
    reviews12mo: 3,
    repoContributors: [{
      fullName: "example/tool", uniqueExternal: 1, contributors: ["alice"],
      mergedPrs12mo: 4, truncated: false,
    }],
    repoReleases: [{ fullName: "example/tool", releases12mo: 2, latestReleaseAt: "2026-12-01T00:00:00Z" }],
    packages: [],
    dependents: [],
    scorecard: null,
    warnings: [],
    ...overrides,
  };
}

export function pkg(overrides = {}) {
  return {
    registry: "npm", name: "tool", source: "discovered",
    repoFullName: "example/tool", version: "1.0.0",
    monthlyDownloads: 1000, totalDownloads: null,
    evidenceUrl: "https://www.npmjs.com/package/tool",
    ...overrides,
  };
}

/** Build a mock fetch from [substringOrRegex, status, body] routes. First match wins. */
export function mockFetch(routes) {
  const calls = [];
  const fn = async (url) => {
    calls.push(String(url));
    for (const [match, status, body] of routes) {
      const hit = match instanceof RegExp ? match.test(String(url)) : String(url).includes(match);
      if (hit) {
        return {
          ok: status >= 200 && status < 300,
          status,
          headers: { get: () => null },
          json: async () => (typeof body === "function" ? body(String(url)) : body),
        };
      }
    }
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
  fn.calls = calls;
  return fn;
}
