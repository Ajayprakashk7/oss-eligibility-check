import { fetchDependents, fetchScorecard } from "./dependents.ts";
import {
  fetchExternalMergedPrs, fetchRepoContributors, fetchRepoReleases,
  fetchReviews12mo, fetchUserAndRepos, makeGitHubClient, topOwnedRepos,
} from "./github.ts";
import type { FetchFn } from "./http.ts";
import { discoverPackages, fetchPackage, packageKey, parsePackageSpec } from "./registries.ts";
import type { PackageEvidence, ProfileData } from "./types.ts";

export interface CollectOptions {
  token?: string;
  fetchFn?: FetchFn;
  now?: Date;
  /** How many top owned repos to crawl for contributors/releases/discovery. Default 5. */
  topRepos?: number;
  /** Explicit package specs, e.g. ["npm:my-lib", "pypi:my_lib"]. */
  packages?: string[];
  /** Auto-discover packages from repo names (metadata-verified). Default true. */
  discover?: boolean;
  /** Pagination cap for per-repo closed-PR crawl. Default 10 pages (1,000 PRs). */
  maxPrPages?: number;
}

/** Gather every measurable piece of evidence. Individual source failures are
 *  recorded as nulls/warnings (reported UNKNOWN), never thrown or guessed.
 *  Only a missing/rate-limited user lookup throws. */
export async function collectProfile(username: string, opts: CollectOptions = {}): Promise<ProfileData> {
  const fetchFn = opts.fetchFn ?? fetch;
  const now = opts.now ?? new Date();
  const gh = makeGitHubClient(fetchFn, opts.token);

  const { user, repos, lastPublicEventAt, warnings } = await fetchUserAndRepos(gh, username);
  const top = topOwnedRepos(repos, opts.topRepos ?? 5);

  const [externalPrs, reviews12mo] = await Promise.all([
    fetchExternalMergedPrs(gh, user.login, now),
    fetchReviews12mo(gh, user.login, now),
  ]);
  if (externalPrs.error) warnings.push(`External merged-PR search failed: ${externalPrs.error}. Set GITHUB_TOKEN to raise rate limits.`);

  const repoContributors = [];
  const repoReleases = [];
  for (const repo of top) {
    repoContributors.push(await fetchRepoContributors(gh, repo, user.login, now, opts.maxPrPages ?? 10));
    repoReleases.push(await fetchRepoReleases(gh, repo, now));
  }

  const packages: PackageEvidence[] = [];
  const seenPkg = new Set<string>();
  const allowedRepos = new Set(repos.filter(r => !r.fork && !r.archived && r.owner.login.toLowerCase() === user.login.toLowerCase()).map(r => r.full_name.toLowerCase()));
  for (const spec of opts.packages ?? []) {
    const { registry, name } = parsePackageSpec(spec);
    const key = packageKey(registry, name);
    if (seenPkg.has(key)) continue;
    seenPkg.add(key);
    const pkg = await fetchPackage(fetchFn, registry, name, { source: "explicit", allowedRepos, now });
    if (pkg) packages.push(pkg);
  }
  if (opts.discover !== false) {
    for (const pkg of await discoverPackages(fetchFn, top, now, warnings)) {
      const key = packageKey(pkg.registry, pkg.name);
      if (seenPkg.has(key)) continue;
      seenPkg.add(key);
      packages.push(pkg);
    }
  }

  const dependents = [];
  for (const pkg of packages) dependents.push(await fetchDependents(fetchFn, pkg));

  const scorecard = top[0] ? await fetchScorecard(fetchFn, top[0].full_name) : null;

  return {
    user, repos, lastPublicEventAt, externalPrs, reviews12mo,
    repoContributors, repoReleases, packages, dependents, scorecard, warnings,
  };
}
