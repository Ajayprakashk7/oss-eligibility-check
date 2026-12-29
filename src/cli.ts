#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { collectProfile } from "./collect.ts";
import { applicationDraft } from "./draft.ts";
import { formatMarkdown, formatReport } from "./format.ts";
import { GitHubError } from "./github.ts";
import { parsePackageSpec } from "./registries.ts";
import { evaluate, VERSION } from "./report.ts";
import type { Report } from "./types.ts";
import { diffReports, formatWatchDiff } from "./watch.ts";

const HELP = `oss-eligibility-check v${VERSION} — honest progress toward Anthropic Claude
for Open Source (6 months Claude Ultra) and OpenAI Codex for OSS (6 months
ChatGPT Pro), measured from public GitHub + registry data. UNKNOWN means
"could not measure", never a guess.

Usage:
  oss-eligibility-check <github-username> [options]

Options:
  --json                 Machine-readable JSON report
  --markdown             Markdown report (for issues/PRs/docs)
  --application-draft    Truthful application draft from measured evidence
  --watch <previous.json>  Diff against a previous --json report
  --package <registry:name>  Include a package (repeatable):
                         npm:my-lib | pypi:my_lib | crates:my-lib | rubygems:my-gem
                         Packages are also auto-discovered from your top repos
                         when registry metadata points back at the repo.
  --no-discover          Skip package auto-discovery
  --repos <n>            Top owned repos to crawl (default 5)
  --output <file>        Write output to file instead of stdout
  --require-eligible     Exit 3 unless a measurable Anthropic scale bar is met
  -h, --help             Show this help
  --version              Show version

Environment:
  GITHUB_TOKEN  Optional. Raises GitHub API rate limits (read-only public data).

Exit codes:
  0  Report generated (and scale bar met, if --require-eligible was given)
  1  Usage error or fatal lookup failure (e.g. user not found, rate limited)
  3  --require-eligible given and no measurable scale bar is met yet
`;

export interface CliArgs {
  username?: string;
  json: boolean;
  markdown: boolean;
  draft: boolean;
  watch?: string;
  packages: string[];
  discover: boolean;
  repos: number;
  output?: string;
  requireEligible: boolean;
  help: boolean;
  version: boolean;
}

export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    json: false, markdown: false, draft: false, packages: [],
    discover: true, repos: 5, requireEligible: false, help: false, version: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Missing value for ${a}`);
      return v;
    };
    switch (a) {
      case "-h": case "--help": args.help = true; break;
      case "--version": args.version = true; break;
      case "--json": args.json = true; break;
      case "--markdown": args.markdown = true; break;
      case "--application-draft": args.draft = true; break;
      case "--watch": args.watch = next(); break;
      case "--package": {
        const spec = next();
        parsePackageSpec(spec); // validate now, before any network call
        args.packages.push(spec);
        break;
      }
      case "--no-discover": args.discover = false; break;
      case "--repos": {
        const n = Number(next());
        if (!Number.isInteger(n) || n < 0 || n > 50) throw new Error("--repos must be an integer 0-50");
        args.repos = n;
        break;
      }
      case "--output": args.output = next(); break;
      case "--require-eligible": args.requireEligible = true; break;
      default:
        if (a.startsWith("-")) throw new Error(`Unknown option: ${a} (see --help)`);
        if (args.username) throw new Error(`Unexpected extra argument: ${a}`);
        args.username = a;
    }
  }
  const formats = [args.json, args.markdown, args.draft].filter(Boolean).length;
  if (formats > 1) throw new Error("Choose only one of --json, --markdown, --application-draft");
  return args;
}

export async function main(argv: string[]): Promise<number> {
  let args: CliArgs;
  try {
    args = parseArgs(argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
  if (args.version) { console.log(VERSION); return 0; }
  if (args.help || !args.username) {
    console.log(HELP);
    return args.help ? 0 : 1;
  }
  if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/.test(args.username)) {
    console.error("Error: pass a valid GitHub username, e.g. oss-eligibility-check torvalds");
    return 1;
  }
  try {
    const data = await collectProfile(args.username, {
      token: process.env.GITHUB_TOKEN,
      topRepos: args.repos,
      packages: args.packages,
      discover: args.discover,
    });
    const report = evaluate(data);
    let out: string;
    if (args.json) out = JSON.stringify(report, null, 2);
    else if (args.markdown) out = formatMarkdown(report);
    else if (args.draft) out = applicationDraft(report);
    else out = formatReport(report);

    if (args.watch) {
      const previous = JSON.parse(readFileSync(args.watch, "utf8")) as Report;
      const diff = diffReports(previous, report);
      out = args.json
        ? JSON.stringify({ report, watch: diff }, null, 2)
        : `${out}\n\n${formatWatchDiff(diff)}`;
    }
    if (args.output) writeFileSync(args.output, out + "\n");
    else console.log(out);
    if (args.requireEligible && !report.anthropic.scaleBarMet) return 3;
    return 0;
  } catch (err) {
    console.error(err instanceof GitHubError || err instanceof Error
      ? `Error: ${err.message}` : `Error: ${String(err)}`);
    return 1;
  }
}

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
let invokedDirectly = false;
try {
  invokedDirectly = Boolean(process.argv[1]) &&
    realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
} catch { invokedDirectly = false; }
if (invokedDirectly) {
  process.exitCode = await main(process.argv);
}
