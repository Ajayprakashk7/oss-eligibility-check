import { getJson, isBotLogin, isoDaysAgo, type FetchFn } from "./http.ts";
import type {
  ExternalPrEvidence, GitHubRepo, GitHubUser, RepoContributors, RepoReleases,
} from "./types.ts";

export type { FetchFn };

export class GitHubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface GitHubClient {
  get<T>(path: string): Promise<{ ok: boolean; status: number; data: T | null; error?: string; rateLimited: boolean }>;
}

export function makeGitHubClient(fetchFn: FetchFn, token?: string): GitHubClient {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  return {
    get: (path) => getJson(fetchFn, `https://api.github.com${path}`, { headers }),
  };
}

const enc = encodeURIComponent;

export async function fetchUserAndRepos(
  gh: GitHubClient, username: string,
): Promise<{ user: GitHubUser; repos: GitHubRepo[]; lastPublicEventAt: string | null; warnings: string[] }> {
  const warnings: string[] = [];
  const userRes = await gh.get<GitHubUser>(`/users/${enc(username)}`);
  if (!userRes.ok || !userRes.data) {
    const hint = userRes.status === 404 ? " (user not found?)"
      : userRes.rateLimited ? " (rate limit — set GITHUB_TOKEN to raise it)" : "";
    throw new GitHubError(`GitHub API ${userRes.status || "network error"} for /users/${username}${hint}`, userRes.status);
  }
  const repos: GitHubRepo[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await gh.get<GitHubRepo[]>(`/users/${enc(username)}/repos?per_page=100&page=${page}&sort=pushed&type=owner`);
    if (!res.ok || !Array.isArray(res.data)) {
      warnings.push(`Repo list incomplete: page ${page} failed (${res.error ?? res.status}).`);
      break;
    }
    repos.push(...res.data);
    if (res.data.length < 100) break;
  }
  let lastPublicEventAt: string | null = null;
  const ev = await gh.get<Array<{ created_at: string }>>(`/users/${enc(username)}/events/public?per_page=1`);
  if (ev.ok && Array.isArray(ev.data)) lastPublicEventAt = ev.data[0]?.created_at ?? null;
  return { user: userRes.data, repos, lastPublicEventAt, warnings };
}

interface SearchResponse {
  total_count: number;
  incomplete_results?: boolean;
  items: Array<{ html_url: string }>;
}

/** Merged PRs to repos the user does not own, last 12 months. Paginated so we
 *  can show sample evidence URLs; total_count is the authoritative count. */
export async function fetchExternalMergedPrs(
  gh: GitHubClient, username: string, now: Date,
): Promise<ExternalPrEvidence> {
  const since = isoDaysAgo(now, 365).slice(0, 10);
  const q = enc(`author:${username} type:pr is:merged -user:${username} merged:>=${since}`);
  const sampleUrls: string[] = [];
  let total: number | null = null;
  let incomplete = false;
  for (let page = 1; page <= 10; page++) {
    const res = await gh.get<SearchResponse>(`/search/issues?q=${q}&per_page=100&page=${page}&sort=updated&order=desc`);
    if (!res.ok || !res.data) {
      return { count: null, incomplete: false, sampleUrls, error: res.error ?? `HTTP ${res.status}` };
    }
    total = res.data.total_count;
    incomplete = incomplete || Boolean(res.data.incomplete_results);
    for (const item of res.data.items ?? []) {
      if (sampleUrls.length < 5) sampleUrls.push(item.html_url);
    }
    if ((res.data.items?.length ?? 0) < 100 || page * 100 >= total) break;
  }
  return { count: total, incomplete, sampleUrls };
}

/** PRs the user reviewed in repos they don't own, last 12 months (discretionary-case signal). */
export async function fetchReviews12mo(
  gh: GitHubClient, username: string, now: Date,
): Promise<number | null> {
  const since = isoDaysAgo(now, 365).slice(0, 10);
  const q = enc(`type:pr reviewed-by:${username} -author:${username} -user:${username} updated:>=${since}`);
  const res = await gh.get<SearchResponse>(`/search/issues?q=${q}&per_page=1`);
  return res.ok && res.data ? res.data.total_count : null;
}

interface PullRequest {
  merged_at: string | null;
  updated_at: string;
  user: { login: string; type?: string } | null;
}

/** Unique external contributors with merged PRs in the last 12 months for one repo.
 *  Pages through closed PRs newest-first and stops once PRs predate the window. */
export async function fetchRepoContributors(
  gh: GitHubClient, repo: GitHubRepo, ownerLogin: string, now: Date, maxPages = 10,
): Promise<RepoContributors> {
  const sinceMs = now.getTime() - 365 * 86_400_000;
  const contributors = new Set<string>();
  let mergedPrs12mo = 0;
  let truncated = false;
  for (let page = 1; page <= maxPages; page++) {
    const res = await gh.get<PullRequest[]>(
      `/repos/${enc(repo.owner.login)}/${enc(repo.name)}/pulls?state=closed&per_page=100&page=${page}&sort=updated&direction=desc`,
    );
    if (!res.ok || !Array.isArray(res.data)) {
      return {
        fullName: repo.full_name, uniqueExternal: null, contributors: [],
        mergedPrs12mo, truncated: true, error: res.error ?? `HTTP ${res.status}`,
      };
    }
    let sawOlderThanWindow = false;
    for (const pr of res.data) {
      if (Date.parse(pr.updated_at) < sinceMs) sawOlderThanWindow = true;
      if (!pr.merged_at || Date.parse(pr.merged_at) < sinceMs) continue;
      mergedPrs12mo++;
      const login = pr.user?.login;
      if (!login) continue;
      if (login.toLowerCase() === ownerLogin.toLowerCase()) continue;
      if (isBotLogin(login, pr.user?.type)) continue;
      contributors.add(login);
    }
    if (res.data.length < 100 || sawOlderThanWindow) break;
    if (page === maxPages) truncated = true;
  }
  return {
    fullName: repo.full_name,
    uniqueExternal: contributors.size,
    contributors: [...contributors].sort(),
    mergedPrs12mo, truncated,
  };
}

export async function fetchRepoReleases(
  gh: GitHubClient, repo: GitHubRepo, now: Date,
): Promise<RepoReleases> {
  const sinceMs = now.getTime() - 365 * 86_400_000;
  const res = await gh.get<Array<{ published_at: string | null; draft: boolean }>>(
    `/repos/${enc(repo.owner.login)}/${enc(repo.name)}/releases?per_page=100`,
  );
  if (!res.ok || !Array.isArray(res.data)) {
    return { fullName: repo.full_name, releases12mo: null, latestReleaseAt: null, error: res.error ?? `HTTP ${res.status}` };
  }
  const published = res.data.filter((r) => !r.draft && r.published_at);
  return {
    fullName: repo.full_name,
    releases12mo: published.filter((r) => Date.parse(r.published_at!) >= sinceMs).length,
    latestReleaseAt: published[0]?.published_at ?? null,
  };
}

/** Top owned, non-fork, non-archived repos: stars first, then recent pushes. */
export function topOwnedRepos(repos: GitHubRepo[], limit: number): GitHubRepo[] {
  return repos
    .filter((r) => !r.fork && !r.archived)
    .sort((a, b) =>
      b.stargazers_count - a.stargazers_count ||
      Date.parse(b.pushed_at ?? "1970-01-01") - Date.parse(a.pushed_at ?? "1970-01-01"))
    .slice(0, limit);
}
