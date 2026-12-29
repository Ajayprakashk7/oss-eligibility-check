export { collectProfile, type CollectOptions } from "./collect.ts";
export { applicationDraft } from "./draft.ts";
export { formatMarkdown, formatReport } from "./format.ts";
export { GitHubError } from "./github.ts";
export { evaluate, OSI_LICENSES, BARS, VERSION } from "./report.ts";
export { parsePackageSpec } from "./registries.ts";
export { diffReports, formatWatchDiff, type WatchDiff } from "./watch.ts";
export type {
  Check, DependentEvidence, GitHubRepo, GitHubUser, PackageEvidence,
  ProfileData, Registry, Report, RepoContributors, Verdict,
} from "./types.ts";

/** Backwards-compatible alias (v0.1 name). */
export { collectProfile as fetchProfile } from "./collect.ts";
