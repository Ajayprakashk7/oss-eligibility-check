import { fmt } from "./http.ts";
import type { Report } from "./types.ts";

export interface WatchDiff {
  username: string;
  previousGeneratedAt: string;
  currentGeneratedAt: string;
  changes: string[];
  verdictChanges: Array<{ id: string; label: string; from: string; to: string }>;
  scaleBarMetBefore: boolean;
  scaleBarMetNow: boolean;
}

function delta(label: string, before: number | null, after: number | null, changes: string[]): void {
  if (before === null && after === null) return;
  if (before === null) { changes.push(`${label}: unknown → ${fmt(after!)}`); return; }
  if (after === null) { changes.push(`${label}: ${fmt(before)} → unknown (measurement failed this run)`); return; }
  if (before !== after) {
    const d = after - before;
    changes.push(`${label}: ${fmt(before)} → ${fmt(after)} (${d > 0 ? "+" : ""}${fmt(d)})`);
  }
}

/** Diff a previous --json report against the current one. */
export function diffReports(previous: Report, current: Report): WatchDiff {
  if (previous.username.toLowerCase() !== current.username.toLowerCase()) {
    throw new Error(`--watch report is for @${previous.username}, current run is @${current.username}; refusing to diff different users.`);
  }
  const changes: string[] = [];
  const p = previous.summary, c = current.summary;
  delta("External merged PRs (12 mo)", p.externalMergedPrs12mo, c.externalMergedPrs12mo, changes);
  delta("Reviews (12 mo)", p.reviews12mo, c.reviews12mo, changes);
  delta("Total stars", p.totalStars, c.totalStars, changes);
  delta("Total forks", p.totalForks, c.totalForks, changes);
  delta("Followers", p.followers, c.followers, changes);
  delta("Combined monthly downloads", p.combinedMonthlyDownloads, c.combinedMonthlyDownloads, changes);
  delta("Best-repo unique external contributors (12 mo)",
    p.bestRepoContributors?.uniqueExternal ?? null,
    c.bestRepoContributors?.uniqueExternal ?? null, changes);
  delta("OSI-licensed repos", p.osiLicensedRepos, c.osiLicensedRepos, changes);

  const verdictChanges: WatchDiff["verdictChanges"] = [];
  const prevChecks = new Map(
    [...previous.anthropic.checks, ...previous.openai.checks].map((x) => [x.id, x]),
  );
  for (const check of [...current.anthropic.checks, ...current.openai.checks]) {
    const before = prevChecks.get(check.id);
    if (before && before.verdict !== check.verdict) {
      verdictChanges.push({ id: check.id, label: check.label, from: before.verdict, to: check.verdict });
    }
  }
  return {
    username: current.username,
    previousGeneratedAt: previous.generatedAt,
    currentGeneratedAt: current.generatedAt,
    changes,
    verdictChanges,
    scaleBarMetBefore: previous.anthropic.scaleBarMet,
    scaleBarMetNow: current.anthropic.scaleBarMet,
  };
}

export function formatWatchDiff(d: WatchDiff): string {
  const lines = [
    `Progress since ${d.previousGeneratedAt.slice(0, 10)} → ${d.currentGeneratedAt.slice(0, 10)} (@${d.username}):`,
  ];
  if (d.changes.length === 0 && d.verdictChanges.length === 0) {
    lines.push("  No measurable change.");
  }
  for (const c of d.changes) lines.push(`  ${c}`);
  for (const v of d.verdictChanges) lines.push(`  Verdict changed: ${v.label}: ${v.from} → ${v.to}`);
  if (!d.scaleBarMetBefore && d.scaleBarMetNow) {
    lines.push("  🎉 A measurable Anthropic scale bar is now met. Verify UNKNOWN tracks, then apply with evidence.");
  } else if (d.scaleBarMetBefore && !d.scaleBarMetNow) {
    lines.push("  ⚠️ Previously met scale bar no longer measures as met (12-month windows move). Re-check before applying.");
  }
  return lines.join("\n");
}
