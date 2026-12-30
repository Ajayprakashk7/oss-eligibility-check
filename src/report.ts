import { DAY_MS, fmt } from "./http.ts";
import { packageKey } from "./registries.ts";
import type { Check, DependentEvidence, PackageEvidence, ProfileData, Report, Verdict } from "./types.ts";

export const VERSION = "1.0.0";

/** SPDX ids that are OSI-approved (common subset). */
export const OSI_LICENSES = new Set([
  "MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "GPL-2.0", "GPL-3.0",
  "LGPL-2.1", "LGPL-3.0", "AGPL-3.0", "MPL-2.0", "EPL-1.0", "EPL-2.0",
  "ISC", "Unlicense", "0BSD", "Artistic-2.0", "MS-PL", "EUPL-1.2", "BSL-1.0",
  "CC0-1.0", "PostgreSQL", "Python-2.0", "Zlib", "MIT-0",
]);

export const BARS = {
  accountAgeYears: 2,
  activityDays: 90,
  externalPrs: 100,
  contributorsPerRepo: 20,
  dependentRepos: 500,
  dependentPackages: 100,
  monthlyDownloads: 200_000,
  criticality: 0.4,
} as const;

function numericCheck(args: {
  id: string; label: string; value: number | null; bar: number;
  unit: string; detail: string; unknownDetail: string;
  action: string; evidence?: string[]; floor?: boolean;
}): Check {
  const { value, bar } = args;
  let verdict: Verdict;
  if (value === null) verdict = "UNKNOWN";
  else if (value >= bar) verdict = "PASS";
  else verdict = args.floor ? "UNKNOWN" : "FAIL";
  return {
    id: args.id, label: args.label, verdict,
    detail: value === null ? args.unknownDetail : args.detail,
    gap: value === null ? undefined
      : value >= bar ? undefined
      : `${fmt(bar - value)} more ${args.unit} needed${args.floor ? " (measured count is a floor — true value may be higher)" : ""}`,
    action: verdict === "PASS" ? undefined : args.action,
    progress: value === null ? undefined : Math.min(1, value / bar),
    evidence: args.evidence,
  };
}

function validCount(value: number | null): number | null {
  return Number.isSafeInteger(value) && value! >= 0 ? value : null;
}
function sanitizeAdoption(data: ProfileData): {packages: PackageEvidence[]; dependents: DependentEvidence[]} {
  const owned = new Set(data.repos.filter(r => !r.fork && !r.archived &&
    r.owner.login.toLowerCase() === data.user.login.toLowerCase()).map(r=>r.full_name.toLowerCase()));
  const packages = new Map<string, PackageEvidence>();
  const deps = new Map<string, DependentEvidence>();
  for (const p of data.packages) {
    const key = packageKey(p.registry,p.name);
    const attributable = Boolean(p.repoFullName && owned.has(p.repoFullName.toLowerCase()));
    const clean: PackageEvidence = attributable ? {...p, monthlyDownloads:validCount(p.monthlyDownloads), totalDownloads:validCount(p.totalDownloads)}
      : {...p, repoFullName:null, version:null, monthlyDownloads:null, totalDownloads:null,
        error:"Unverified repository attribution; excluded from eligibility metrics."};
    const existing = packages.get(key);
    if (existing) {
      if (existing.repoFullName?.toLowerCase() !== clean.repoFullName?.toLowerCase() ||
          existing.monthlyDownloads !== clean.monthlyDownloads || existing.totalDownloads !== clean.totalDownloads) {
        packages.set(key,{...existing,repoFullName:null,version:null,monthlyDownloads:null,totalDownloads:null,
          error:"Conflicting duplicate package evidence; excluded from eligibility metrics."});
      }
    } else packages.set(key,clean);
  }
  for (const d of data.dependents) {
    const key = packageKey(d.registry,d.name);
    const attributable = Boolean(packages.get(key)?.repoFullName);
    const clean = attributable ? {...d,dependentRepos:validCount(d.dependentRepos),dependentPackages:validCount(d.dependentPackages),depsDevDependentPackages:validCount(d.depsDevDependentPackages)}
      : {...d,dependentRepos:null,dependentPackages:null,depsDevDependentPackages:null,error:"Unverified package or missing attribution; excluded."};
    const existing=deps.get(key);
    if(existing) {
      if(existing.dependentRepos!==clean.dependentRepos||existing.dependentPackages!==clean.dependentPackages||existing.depsDevDependentPackages!==clean.depsDevDependentPackages)
        deps.set(key,{...existing,dependentRepos:null,dependentPackages:null,depsDevDependentPackages:null,error:"Conflicting duplicate dependent evidence; excluded."});
    } else deps.set(key,clean);
  }
  return {packages:[...packages.values()],dependents:[...deps.values()]};
}

export function evaluate(data: ProfileData, now: Date = new Date()): Report {
  const { user, repos } = data;
  const own = repos.filter((r) => !r.fork && r.owner.login.toLowerCase() === user.login.toLowerCase());
  const adoption = sanitizeAdoption(data);
  const totalStars = own.reduce((s, r) => s + r.stargazers_count, 0);
  const totalForks = own.reduce((s, r) => s + r.forks_count, 0);
  const osi = own.filter((r) => r.license?.spdx_id && OSI_LICENSES.has(r.license.spdx_id));
  const ageYears = (now.getTime() - Date.parse(user.created_at)) / (365.25 * DAY_MS);

  const activityCandidates = [data.lastPublicEventAt, ...own.map((r) => r.pushed_at)]
    .filter((d): d is string => Boolean(d));
  const lastActivity = activityCandidates.sort().at(-1) ?? null;
  const daysSinceActivity = lastActivity
    ? Math.floor((now.getTime() - Date.parse(lastActivity)) / DAY_MS)
    : null;

  // --- contributors track ---
  const activeOwn = new Set(own.filter(r=>!r.archived).map(r=>r.full_name.toLowerCase()));
  const contrib = data.repoContributors.map(c=>activeOwn.has(c.fullName.toLowerCase())
    ? {...c,uniqueExternal:validCount(c.uniqueExternal)}
    : {...c,uniqueExternal:null,contributors:[],mergedPrs12mo:0,error:"Unverified active owned repository; excluded from eligibility metrics."});
  const bestContrib = [...contrib]
    .filter((c) => c.uniqueExternal !== null)
    .sort((a, b) => (b.uniqueExternal ?? 0) - (a.uniqueExternal ?? 0))[0] ?? null;
  const contribFloor = Boolean(bestContrib?.truncated) ||
    contrib.some((c) => c.uniqueExternal === null);
  const contributorsCheck = numericCheck({
    id: "contributors",
    label: `${BARS.contributorsPerRepo}+ unique external contributors with merged PRs (12 mo) on one repo`,
    value: bestContrib?.uniqueExternal ?? null,
    bar: BARS.contributorsPerRepo,
    unit: "unique external contributors on a single repo",
    floor: contribFloor && (bestContrib?.uniqueExternal ?? 0) < BARS.contributorsPerRepo,
    detail: bestContrib
      ? `Best repo ${bestContrib.fullName}: ${bestContrib.uniqueExternal} unique external contributor(s) from ${bestContrib.mergedPrs12mo} merged PRs in 12 mo${bestContrib.truncated ? " (crawl truncated — floor)" : ""}. Checked ${contrib.length} top repo(s); use --repos to widen.`
      : "",
    unknownDetail: contrib.length === 0
      ? "No owned non-fork repos to check"
      : `Contributor crawl failed for checked repos (${contrib.map((c) => c.error).filter(Boolean).join("; ") || "unknown error"})`,
    action: "Grow one repo's contributor base: label good-first-issues, add CONTRIBUTING, submit the project to awesome-lists/directories, review external PRs fast.",
    evidence: bestContrib ? [`https://github.com/${bestContrib.fullName}/pulls?q=is%3Apr+is%3Amerged`] : undefined,
  });

  // --- downloads track ---
  const measuredPkgs = adoption.packages.filter((p) => p.monthlyDownloads !== null);
  const combinedDownloads = adoption.packages.length === 0 ? null
    : measuredPkgs.length === 0 ? null
    : validCount(measuredPkgs.reduce((s, p) => s + (p.monthlyDownloads ?? 0), 0));
  const downloadsIncomplete = adoption.packages.some((p) => p.monthlyDownloads === null);
  const downloadsCheck = numericCheck({
    id: "downloads",
    label: `${fmt(BARS.monthlyDownloads)}+ combined monthly package downloads`,
    value: combinedDownloads,
    bar: BARS.monthlyDownloads,
    unit: "monthly downloads",
    floor: downloadsIncomplete,
    detail: `${fmt(combinedDownloads ?? 0)} combined monthly downloads across ${measuredPkgs.length} measured package(s): ` +
      measuredPkgs.map((p) => `${p.registry}:${p.name} ${fmt(p.monthlyDownloads!)}`).join(", ") +
      (downloadsIncomplete ? `. ${adoption.packages.length - measuredPkgs.length} package(s) have no monthly figure and are excluded (floor).` : ""),
    unknownDetail: adoption.packages.length === 0
      ? "No packages discovered from your top repos and none passed via --package. If you publish packages under different names, pass --package registry:name."
      : "Packages found but no registry returned a monthly download count.",
    action: "Publish/maintain packages where users already are (npm/PyPI/crates.io), get listed in ecosystem directories, and pass --package for anything discovery missed.",
    evidence: adoption.packages.map((p) => p.evidenceUrl),
  });

  // --- dependents track ---
  const deps = adoption.dependents;
  const bestDepRepos = deps.reduce<number | null>((m, d) =>
    d.dependentRepos === null ? m : Math.max(m ?? 0, d.dependentRepos), null);
  const bestDepPkgs = deps.reduce<number | null>((m, d) =>
    d.dependentPackages === null ? m : Math.max(m ?? 0, d.dependentPackages), null);
  const combinedDepRepos = deps.some((d) => d.dependentRepos !== null)
    ? deps.reduce((s, d) => s + (d.dependentRepos ?? 0), 0) : null;
  const combinedDepPkgs = deps.some((d) => d.dependentPackages !== null)
    ? deps.reduce((s, d) => s + (d.dependentPackages ?? 0), 0) : null;
  let dependentsVerdict: Verdict;
  if ((bestDepRepos ?? 0) >= BARS.dependentRepos || (bestDepPkgs ?? 0) >= BARS.dependentPackages) {
    dependentsVerdict = "PASS";
  } else if (bestDepRepos === null && bestDepPkgs === null) {
    dependentsVerdict = "UNKNOWN";
  } else if (deps.some(d => d.dependentRepos === null || d.dependentPackages === null) || (combinedDepRepos ?? 0) >= BARS.dependentRepos || (combinedDepPkgs ?? 0) >= BARS.dependentPackages) {
    dependentsVerdict = "UNKNOWN"; // bar may be per-project; combined-only is ambiguous
  } else {
    dependentsVerdict = "FAIL";
  }
  const dependentsCheck: Check = {
    id: "dependents",
    label: `${BARS.dependentRepos}+ dependent repos or ${BARS.dependentPackages}+ dependent packages`,
    verdict: dependentsVerdict,
    detail: deps.length === 0
      ? "No packages to measure dependents for. Pass --package registry:name, or verify manually on each repo's Insights → Dependency graph → Dependents page."
      : `Best single package: ${bestDepRepos === null ? "unknown" : fmt(bestDepRepos)} dependent repos, ${bestDepPkgs === null ? "unknown" : fmt(bestDepPkgs)} dependent packages (ecosyste.ms). Combined across ${deps.length} package(s): ${combinedDepRepos === null ? "unknown" : fmt(combinedDepRepos)} repos / ${combinedDepPkgs === null ? "unknown" : fmt(combinedDepPkgs)} packages (may double-count).` +
        deps.filter((d) => d.depsDevDependentPackages !== null)
          .map((d) => ` deps.dev cross-check ${d.registry}:${d.name}: ${fmt(d.depsDevDependentPackages!)} dependent packages.`).join(""),
    gap: dependentsVerdict === "PASS" ? undefined
      : `Need ${BARS.dependentRepos} dependent repos or ${BARS.dependentPackages} dependent packages on one project (best so far: ${bestDepRepos ?? "unknown"} repos / ${bestDepPkgs ?? "unknown"} packages)`,
    action: "Dependents follow adoption: ship a package other projects build on, keep its API stable, and get it into ecosystem directories/templates.",
    progress: Math.min(1, Math.max(
      (bestDepRepos ?? 0) / BARS.dependentRepos,
      (bestDepPkgs ?? 0) / BARS.dependentPackages,
    )),
    evidence: deps.map((d) => d.evidenceUrl),
  };

  const prs = data.externalPrs;
  const anthropicChecks: Check[] = [
    {
      id: "github-age", label: `GitHub account ≥ ${BARS.accountAgeYears} years`,
      verdict: ageYears >= BARS.accountAgeYears ? "PASS" : "FAIL",
      detail: `${ageYears.toFixed(1)} years (joined ${user.created_at.slice(0, 10)})`,
      gap: ageYears >= BARS.accountAgeYears ? undefined
        : `Account reaches ${BARS.accountAgeYears} years on ${new Date(Date.parse(user.created_at) + BARS.accountAgeYears * 365.25 * DAY_MS).toISOString().slice(0, 10)}`,
      progress: Math.min(1, ageYears / BARS.accountAgeYears),
    },
    {
      id: "recent-activity", label: `Public OSS activity in last ${BARS.activityDays} days`,
      verdict: daysSinceActivity === null ? "UNKNOWN" : daysSinceActivity <= BARS.activityDays ? "PASS" : "FAIL",
      detail: daysSinceActivity === null ? "No public activity visible via API"
        : `Last visible activity ${daysSinceActivity}d ago (${lastActivity!.slice(0, 10)})`,
      action: daysSinceActivity !== null && daysSinceActivity > BARS.activityDays
        ? "Push a release, merge a PR, or contribute publicly — then re-run." : undefined,
    },
    {
      id: "osi-license", label: "At least one OSI-licensed project",
      verdict: osi.length > 0 ? "PASS" : "FAIL",
      detail: osi.length
        ? `${osi.length} repo(s), e.g. ${osi[0].full_name} (${osi[0].license!.spdx_id})`
        : "No OSI licence detected on owned public repos",
      action: osi.length ? undefined : "Add an OSI licence file (e.g. MIT) to your main project repo.",
    },
    numericCheck({
      id: "external-prs",
      label: `${BARS.externalPrs}+ merged PRs to repos you don't own (12 mo)`,
      value: prs.count, bar: BARS.externalPrs, unit: "merged external PRs",
      floor: prs.incomplete,
      detail: `${prs.count} merged external PRs in last 12 months${prs.incomplete ? " (GitHub search incomplete — floor)" : ""}`,
      unknownDetail: `Search API unavailable${prs.error ? ` (${prs.error})` : ""} — set GITHUB_TOKEN and re-run`,
      action: "Contribute merged fixes/features to projects you use; roughly 2 merged PRs/week reaches 100 in a year. Quality over quantity — maintainers reject spam.",
      evidence: prs.sampleUrls.length ? prs.sampleUrls : undefined,
    }),
    contributorsCheck,
    dependentsCheck,
    downloadsCheck,
    {
      id: "openssf",
      label: `OpenSSF criticality score ≥ ${BARS.criticality} on a maintained repo`,
      verdict: "UNKNOWN",
      detail: "Criticality scores are published as a dataset (ossf/criticality_score), not a per-repo API, so this cannot be measured here." +
        (data.scorecard
          ? ` Related signal: OpenSSF Scorecard for ${data.scorecard.fullName} is ${data.scorecard.score}/10${data.scorecard.date ? ` (${data.scorecard.date})` : ""} — Scorecard is not the criticality score.`
          : ""),
      action: "Check the criticality dataset at https://github.com/ossf/criticality_score for your repo; if absent or below 0.4, this track is not yours yet.",
      evidence: ["https://github.com/ossf/criticality_score"],
    },
    {
      id: "core-contributor",
      label: "Listed committer/maintainer on a recognised foundation/language project",
      verdict: "UNKNOWN",
      detail: "Cannot be inferred from APIs — self-declare with a link to the foundation/language roster if it applies.",
      action: "If you hold such a role, cite the roster URL in your application; otherwise ignore this track.",
    },
  ];

  const generalIds = ["github-age", "recent-activity", "osi-license"];
  const general = anthropicChecks.filter((c) => generalIds.includes(c.id));
  const generalRequirementsMet = general.some((c) => c.verdict === "FAIL") ? false
    : general.some((c) => c.verdict === "UNKNOWN") ? null : true;
  const scaleIds = ["external-prs", "contributors", "dependents", "downloads", "openssf", "core-contributor"];
  const scaleBarMet = anthropicChecks.some((c) => scaleIds.includes(c.id) && c.verdict === "PASS");

  const releases12mo = data.repoReleases.reduce((s, r) => s + (r.releases12mo ?? 0), 0);
  const openaiChecks: Check[] = [
    {
      id: "maintainer", label: "Primary/core maintainer of an active public project",
      verdict: own.length > 0 && daysSinceActivity !== null && daysSinceActivity <= 90 ? "UNKNOWN" : "FAIL",
      detail: `${own.length} owned public repo(s), last activity ${daysSinceActivity === null ? "unknown" : `${daysSinceActivity}d ago`}. Core-maintainer status on external projects cannot be inferred from the API.`,
      action: "Name the project(s) you primarily maintain and link evidence (releases, triage) in the application.",
    },
    {
      id: "adoption", label: "Meaningful adoption / ecosystem importance (no published threshold)",
      verdict: totalStars >= 100 || totalForks >= 25 || (combinedDownloads ?? 0) >= 10_000 ? "UNKNOWN" : "FAIL",
      detail: `${fmt(totalStars)} stars, ${fmt(totalForks)} forks, ${fmt(user.followers)} followers` +
        (combinedDownloads !== null ? `, ${fmt(combinedDownloads)} combined monthly downloads` : "") +
        (bestDepRepos !== null ? `, up to ${fmt(bestDepRepos)} dependent repos on one package` : "") +
        " — OpenAI publishes no numeric bar; selection is discretionary.",
      action: "Grow real adoption (users, dependents, downloads) and cite the strongest numbers with links.",
    },
    {
      id: "maintenance-evidence", label: "Evidence of active maintenance (releases, reviews, triage)",
      verdict: daysSinceActivity !== null && daysSinceActivity <= 90 ? "PASS" : "FAIL",
      detail: `${releases12mo} release(s) in 12 mo across checked repos; ` +
        (data.reviews12mo === null ? "review count unknown (search unavailable)"
          : `${data.reviews12mo} PR(s) reviewed in other people's repos in 12 mo`) +
        `; last visible activity ${daysSinceActivity === null ? "unknown" : `${daysSinceActivity}d ago`}.`,
      action: daysSinceActivity !== null && daysSinceActivity > 90
        ? "Ship a release and triage issues/PRs publicly, then re-run." : undefined,
    },
  ];

  const unknowns: string[] = [];
  for (const c of [...anthropicChecks, ...openaiChecks]) {
    if (c.verdict === "UNKNOWN") unknowns.push(`${c.label} — ${c.detail}`);
  }

  return {
    tool: "oss-eligibility-check",
    version: VERSION,
    username: user.login,
    generatedAt: now.toISOString(),
    summary: {
      accountAgeYears: Number(ageYears.toFixed(2)),
      publicRepos: user.public_repos,
      ownedRepos: own.length,
      totalStars, totalForks,
      followers: user.followers,
      lastPublicActivityAt: lastActivity,
      externalMergedPrs12mo: prs.count,
      reviews12mo: data.reviews12mo,
      osiLicensedRepos: osi.length,
      bestRepoContributors: bestContrib
        ? { fullName: bestContrib.fullName, uniqueExternal: bestContrib.uniqueExternal } : null,
      combinedMonthlyDownloads: combinedDownloads,
      packagesChecked: adoption.packages.length,
      topRepos: [...own].sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 5)
        .map((r) => ({
          fullName: r.full_name, stars: r.stargazers_count, forks: r.forks_count,
          license: r.license?.spdx_id ?? null, description: r.description, url: r.html_url,
        })),
    },
    anthropic: {
      checks: anthropicChecks, generalRequirementsMet, scaleBarMet,
      note: scaleBarMet
        ? "A measurable scale bar is met. General requirements still apply and Anthropic reviews applications; meeting a bar does not guarantee acceptance."
        : "No measurable scale bar met yet. UNKNOWN tracks (OpenSSF criticality, foundation role, or any rate-limited measurement) could still qualify you — verify those before applying, and consider the discretionary ecosystem-impact route only with real evidence.",
    },
    openai: {
      checks: openaiChecks,
      note: "OpenAI Codex for Open Source publishes no numeric threshold; selected primary/core maintainers receive 6 months of ChatGPT Pro. Signals here are indicative, not a verdict.",
    },
    packages: adoption.packages,
    dependents: adoption.dependents,
    repoContributors: contrib,
    unknowns,
    warnings: data.warnings,
  };
}
