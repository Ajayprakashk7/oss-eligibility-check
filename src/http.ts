export type FetchFn = typeof fetch;

export interface HttpResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: string;
  rateLimited: boolean;
}

const UA = "oss-eligibility-check/1.0 (+https://github.com/Ajayprakashk7/oss-eligibility-check)";

/** GET JSON with timeout. Never throws: failures come back as { ok:false } so
 *  callers can report UNKNOWN instead of crashing or guessing. */
export async function getJson<T = unknown>(
  fetchFn: FetchFn,
  url: string,
  opts: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<HttpResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20_000);
  try {
    const res = await fetchFn(url, {
      headers: { accept: "application/json", "user-agent": UA, ...opts.headers },
      signal: controller.signal,
    });
    const rateLimited =
      res.status === 429 ||
      (res.status === 403 && res.headers?.get?.("x-ratelimit-remaining") === "0");
    if (!res.ok) {
      return {
        ok: false, status: res.status, data: null, rateLimited,
        error: rateLimited ? `rate limited (HTTP ${res.status})` : `HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data, rateLimited: false };
  } catch (err) {
    return {
      ok: false, status: 0, data: null, rateLimited: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function isBotLogin(login: string, type?: string | null): boolean {
  if (type === "Bot") return true;
  const lower = login.toLowerCase();
  if (lower.endsWith("[bot]") || lower.endsWith("-bot")) return true;
  return new Set([
    "dependabot", "renovate", "github-actions", "codecov", "coveralls",
    "snyk-bot", "pre-commit-ci", "allcontributors", "imgbot", "stale",
    "semantic-release-bot", "greenkeeper", "pyup-bot", "deepsource-autofix",
  ]).has(lower);
}

/** Normalise a repository URL from registry metadata to "owner/repo" (lowercase), or null. */
export function repoSlugFromUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string" || !url) return null;
  try {
    const normalized = url.trim().replace(/^git\+/, "")
      .replace(/^git@github\.com:/i, "ssh://git@github.com/");
    const parsed = new URL(normalized);
    if (parsed.hostname.toLowerCase() !== "github.com" || parsed.port ||
        !["https:", "http:", "git:", "ssh:"].includes(parsed.protocol) ||
        parsed.password || (parsed.username && !(parsed.protocol === "ssh:" && parsed.username === "git"))) return null;
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length !== 2) return null;
    const owner = parts[0], repo = parts[1].replace(/\.git$/i, "");
    if (!/^[A-Za-z0-9-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo) || repo === "." || repo === "..") return null;
    return `${owner}/${repo}`.toLowerCase();
  } catch { return null; }
}

export const DAY_MS = 86_400_000;
export function isoDaysAgo(now: Date, days: number): string {
  return new Date(now.getTime() - days * DAY_MS).toISOString();
}
export function fmt(n: number): string {
  return n.toLocaleString("en-US");
}
