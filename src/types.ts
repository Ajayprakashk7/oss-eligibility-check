export type Verdict = "PASS" | "FAIL" | "UNKNOWN";
export type Registry = "npm" | "pypi" | "crates" | "rubygems";

export interface GitHubUser {
  login: string;
  name: string | null;
  created_at: string;
  public_repos: number;
  followers: number;
  following: number;
  html_url: string;
}

export interface GitHubRepo {
  name: string;
  full_name: string;
  owner: { login: string };
  html_url: string;
  description: string | null;
  fork: boolean;
  archived?: boolean;
  stargazers_count: number;
  forks_count: number;
  open_issues_count?: number;
  pushed_at: string | null;
  created_at?: string;
  license: { spdx_id: string | null; name: string } | null;
  language: string | null;
}

export interface ExternalPrEvidence {
  /** Merged PRs to repos not owned by the user, last 12 months. Null = unknown. */
  count: number | null;
  /** True when GitHub search reported incomplete results (count is a floor). */
  incomplete: boolean;
  sampleUrls: string[];
  error?: string;
}

export interface RepoContributors {
  fullName: string;
  /** Unique external (non-owner, non-bot) authors of PRs merged in last 12 mo. Null = unknown. */
  uniqueExternal: number | null;
  contributors: string[];
  mergedPrs12mo: number;
  /** True when pagination cap hit before covering the full 12 months (count is a floor). */
  truncated: boolean;
  error?: string;
}

export interface RepoReleases {
  fullName: string;
  releases12mo: number | null;
  latestReleaseAt: string | null;
  error?: string;
}

export interface PackageEvidence {
  registry: Registry;
  name: string;
  source: "explicit" | "discovered";
  /** Repository matched by public registry metadata and observed owned non-fork repo list, or null if unverified. */
  repoFullName: string | null;
  version: string | null;
  /** Monthly downloads. Null = unknown/unavailable for this registry. */
  monthlyDownloads: number | null;
  totalDownloads: number | null;
  evidenceUrl: string;
  note?: string;
  error?: string;
}

export interface DependentEvidence {
  registry: Registry;
  name: string;
  dependentRepos: number | null;
  dependentPackages: number | null;
  /** deps.dev cross-check (dependent packages in its graph), when available. */
  depsDevDependentPackages: number | null;
  evidenceUrl: string;
  error?: string;
}

export interface ScorecardEvidence {
  fullName: string;
  score: number;
  date: string | null;
}

export interface ProfileData {
  user: GitHubUser;
  repos: GitHubRepo[];
  lastPublicEventAt: string | null;
  externalPrs: ExternalPrEvidence;
  /** PRs reviewed by the user in other people's repos, last 12 mo. Null = unknown. */
  reviews12mo: number | null;
  repoContributors: RepoContributors[];
  repoReleases: RepoReleases[];
  packages: PackageEvidence[];
  dependents: DependentEvidence[];
  scorecard: ScorecardEvidence | null;
  /** Non-fatal problems encountered while gathering evidence. */
  warnings: string[];
}

export interface Check {
  id: string;
  label: string;
  verdict: Verdict;
  detail: string;
  /** How far from the bar, in plain words, when measurable. */
  gap?: string;
  /** Concrete next action to close the gap. */
  action?: string;
  /** 0-1 progress toward the bar, when a numeric bar exists. */
  progress?: number;
  evidence?: string[];
}

export interface Report {
  tool: string;
  version: string;
  username: string;
  generatedAt: string;
  summary: {
    accountAgeYears: number;
    publicRepos: number;
    ownedRepos: number;
    totalStars: number;
    totalForks: number;
    followers: number;
    lastPublicActivityAt: string | null;
    externalMergedPrs12mo: number | null;
    reviews12mo: number | null;
    osiLicensedRepos: number;
    bestRepoContributors: { fullName: string; uniqueExternal: number | null } | null;
    combinedMonthlyDownloads: number | null;
    packagesChecked: number;
    topRepos: Array<{
      fullName: string; stars: number; forks: number;
      license: string | null; description: string | null; url: string;
    }>;
  };
  anthropic: { checks: Check[]; generalRequirementsMet: boolean | null; scaleBarMet: boolean; note: string };
  openai: { checks: Check[]; note: string };
  packages: PackageEvidence[];
  dependents: DependentEvidence[];
  repoContributors: RepoContributors[];
  unknowns: string[];
  warnings: string[];
}
