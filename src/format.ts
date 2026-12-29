import { fmt } from "./http.ts";
import type { Check, Report } from "./types.ts";

const ICON = { PASS: "✅ PASS", FAIL: "❌ FAIL", UNKNOWN: "❔ UNKNOWN" } as const;

function checkLines(c: Check): string[] {
  const lines = [
    `  ${ICON[c.verdict]}  ${c.label}${c.progress !== undefined ? ` (${Math.round(c.progress * 100)}% of bar)` : ""}`,
    `         ${c.detail}`,
  ];
  if (c.gap) lines.push(`         Gap: ${c.gap}`);
  if (c.action) lines.push(`         Next: ${c.action}`);
  return lines;
}

export function formatReport(r: Report): string {
  const s = r.summary;
  const lines: string[] = [
    `OSS eligibility check — @${r.username} (${r.generatedAt.slice(0, 10)})`,
    "",
    `Account age: ${s.accountAgeYears}y · Public repos: ${s.publicRepos} (owned non-fork: ${s.ownedRepos}) · Stars: ${fmt(s.totalStars)} · Forks: ${fmt(s.totalForks)} · Followers: ${fmt(s.followers)}`,
    `Last public activity: ${s.lastPublicActivityAt?.slice(0, 10) ?? "unknown"} · External merged PRs (12mo): ${s.externalMergedPrs12mo ?? "unknown"} · Reviews (12mo): ${s.reviews12mo ?? "unknown"} · OSI-licensed repos: ${s.osiLicensedRepos}`,
    `Combined monthly downloads: ${s.combinedMonthlyDownloads === null ? "unknown (no packages measured)" : fmt(s.combinedMonthlyDownloads)} across ${s.packagesChecked} package(s)`,
    "",
    "Top repos:",
    ...(s.topRepos.length
      ? s.topRepos.map((t) => `  ${t.fullName} — ★${fmt(t.stars)} ⑂${fmt(t.forks)} ${t.license ?? "no licence"}`)
      : ["  (none)"]),
  ];
  if (r.packages.length) {
    lines.push("", "Packages measured:");
    for (const p of r.packages) {
      lines.push(
        `  ${p.registry}:${p.name} (${p.source}${p.repoFullName ? `, ${p.repoFullName}` : ""}) — ` +
        `${p.monthlyDownloads === null ? "monthly downloads unknown" : `${fmt(p.monthlyDownloads)}/month`}` +
        `${p.totalDownloads !== null ? `, ${fmt(p.totalDownloads)} total` : ""} — ${p.evidenceUrl}` +
        `${p.error ? ` [${p.error}]` : ""}`,
      );
    }
  }
  if (r.repoContributors.length) {
    lines.push("", "External contributors with merged PRs (12 mo), checked repos:");
    for (const c of r.repoContributors) {
      lines.push(`  ${c.fullName} — ${c.uniqueExternal === null ? "unknown" : c.uniqueExternal} unique external contributor(s), ${c.mergedPrs12mo} merged PRs${c.truncated ? " (floor: crawl truncated/failed)" : ""}`);
    }
  }
  lines.push(
    "",
    "Anthropic — Claude for Open Source (6 months Claude Ultra):",
    ...r.anthropic.checks.flatMap(checkLines),
    `  → ${r.anthropic.note}`,
    "",
    "OpenAI — Codex for Open Source (6 months ChatGPT Pro):",
    ...r.openai.checks.flatMap(checkLines),
    `  → ${r.openai.note}`,
  );
  if (r.warnings.length) {
    lines.push("", "Warnings (evidence gaps, not guesses):", ...r.warnings.map((w) => `  - ${w}`));
  }
  lines.push(
    "",
    "Honest unknowns (verify manually):",
    ...(r.unknowns.length ? r.unknowns.map((u) => `  - ${u}`) : ["  - none"]),
  );
  return lines.join("\n");
}

export function formatMarkdown(r: Report): string {
  const s = r.summary;
  const table = (checks: Check[]) => [
    "| Verdict | Bar | Evidence | Gap | Next action |",
    "|---|---|---|---|---|",
    ...checks.map((c) =>
      `| ${ICON[c.verdict]} | ${c.label} | ${c.detail.replace(/\|/g, "\\|")} | ${c.gap ?? "—"} | ${c.action ?? "—"} |`),
  ];
  const lines: string[] = [
    `# OSS eligibility check — @${r.username}`,
    "",
    `_Generated ${r.generatedAt.slice(0, 10)} by oss-eligibility-check v${r.version}. Unofficial; verify program terms on Anthropic's and OpenAI's official pages._`,
    "",
    `- Account age: ${s.accountAgeYears}y · Public repos: ${s.publicRepos} · Stars: ${fmt(s.totalStars)} · Forks: ${fmt(s.totalForks)} · Followers: ${fmt(s.followers)}`,
    `- Last public activity: ${s.lastPublicActivityAt?.slice(0, 10) ?? "unknown"} · External merged PRs (12 mo): ${s.externalMergedPrs12mo ?? "unknown"} · Reviews (12 mo): ${s.reviews12mo ?? "unknown"}`,
    `- Combined monthly downloads: ${s.combinedMonthlyDownloads === null ? "unknown" : fmt(s.combinedMonthlyDownloads)} across ${s.packagesChecked} package(s)`,
    "",
    "## Anthropic — Claude for Open Source (6 months Claude Ultra)",
    "",
    ...table(r.anthropic.checks),
    "",
    `> ${r.anthropic.note}`,
    "",
    "## OpenAI — Codex for Open Source (6 months ChatGPT Pro)",
    "",
    ...table(r.openai.checks),
    "",
    `> ${r.openai.note}`,
  ];
  if (r.packages.length) {
    lines.push("", "## Packages measured", "",
      "| Package | Source | Monthly downloads | Total downloads | Evidence |",
      "|---|---|---|---|---|",
      ...r.packages.map((p) =>
        `| ${p.registry}:${p.name} | ${p.source}${p.repoFullName ? ` (${p.repoFullName})` : ""} | ${p.monthlyDownloads === null ? "unknown" : fmt(p.monthlyDownloads)} | ${p.totalDownloads === null ? "—" : fmt(p.totalDownloads)} | ${p.evidenceUrl} |`));
  }
  if (r.warnings.length) {
    lines.push("", "## Warnings", "", ...r.warnings.map((w) => `- ${w}`));
  }
  lines.push("", "## Honest unknowns", "",
    ...(r.unknowns.length ? r.unknowns.map((u) => `- ${u}`) : ["- none"]));
  return lines.join("\n");
}
