import { getJson, repoSlugFromUrl, type FetchFn } from "./http.ts";
import type { GitHubRepo, PackageEvidence, Registry } from "./types.ts";

export const REGISTRIES: Registry[] = ["npm", "pypi", "crates", "rubygems"];

/** PyPI project-name identity (PEP 503); preserve distinct names elsewhere. */
export function packageKey(registry: Registry, name: string): string {
  const normalized = registry === "pypi" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name.toLowerCase();
  return `${registry}:${normalized}`;
}

export function parsePackageSpec(spec: string): { registry: Registry; name: string } {
  const m = spec.match(/^(npm|pypi|crates|rubygems):(.+)$/i);
  if (!m) {
    throw new Error(`Invalid --package "${spec}". Use registry:name, e.g. --package npm:my-lib, --package pypi:my_lib, --package crates:my-lib, --package rubygems:my-gem`);
  }
  return { registry: m[1].toLowerCase() as Registry, name: m[2].trim() };
}

export function packagePageUrl(registry: Registry, name: string): string {
  switch (registry) {
    case "npm": return `https://www.npmjs.com/package/${name}`;
    case "pypi": return `https://pypi.org/project/${name}/`;
    case "crates": return `https://crates.io/crates/${name}`;
    case "rubygems": return `https://rubygems.org/gems/${name}`;
  }
}

interface RegistryMeta {
  exists: boolean;
  version: string | null;
  repoSlug: string | null;
  totalDownloads: number | null;
  error?: string;
}

async function fetchMeta(fetchFn: FetchFn, registry: Registry, name: string): Promise<RegistryMeta> {
  const enc = encodeURIComponent;
  if (registry === "npm") {
    const res = await getJson<any>(fetchFn, `https://registry.npmjs.org/${enc(name)}`);
    if (res.status === 404) return { exists: false, version: null, repoSlug: null, totalDownloads: null };
    if (!res.ok || !res.data) return { exists: false, version: null, repoSlug: null, totalDownloads: null, error: res.error };
    const repo = res.data.repository;
    const url = typeof repo === "string" ? repo : repo?.url;
    return {
      exists: true,
      version: res.data["dist-tags"]?.latest ?? null,
      repoSlug: repoSlugFromUrl(url),
      totalDownloads: null,
    };
  }
  if (registry === "pypi") {
    const res = await getJson<any>(fetchFn, `https://pypi.org/pypi/${enc(name)}/json`);
    if (res.status === 404) return { exists: false, version: null, repoSlug: null, totalDownloads: null };
    if (!res.ok || !res.data) return { exists: false, version: null, repoSlug: null, totalDownloads: null, error: res.error };
    const info = res.data.info ?? {};
    // Arbitrary documentation, funding and issue-tracker URLs are not source attribution.
    const entries = Object.entries(info.project_urls ?? {}).filter(([label]) =>
      /^(source(?: code)?|repository|code|github|homepage|home page)$/i.test(label.trim()));
    const explicit = entries.filter(([label]) => !/^(homepage|home page)$/i.test(label.trim()));
    const urls: unknown[] = explicit.length ? explicit.map(([,url])=>url)
      : [info.home_page, ...entries.map(([,url])=>url)];
    const slugs = new Set(urls.map(u => typeof u === "string" ? repoSlugFromUrl(u) : null).filter(Boolean));
    const slug = slugs.size === 1 ? [...slugs][0] ?? null : null;
    return { exists: true, version: info.version ?? null, repoSlug: slug, totalDownloads: null };
  }
  if (registry === "crates") {
    const res = await getJson<any>(fetchFn, `https://crates.io/api/v1/crates/${enc(name)}`);
    if (res.status === 404) return { exists: false, version: null, repoSlug: null, totalDownloads: null };
    if (!res.ok || !res.data?.crate) return { exists: false, version: null, repoSlug: null, totalDownloads: null, error: res.error };
    const c = res.data.crate;
    return {
      exists: true,
      version: c.max_stable_version ?? c.newest_version ?? null,
      repoSlug: repoSlugFromUrl(c.repository),
      totalDownloads: Number.isSafeInteger(c.downloads) && c.downloads >= 0 ? c.downloads : null,
    };
  }
  // rubygems
  const res = await getJson<any>(fetchFn, `https://rubygems.org/api/v1/gems/${enc(name)}.json`);
  if (res.status === 404) return { exists: false, version: null, repoSlug: null, totalDownloads: null };
  if (!res.ok || !res.data) return { exists: false, version: null, repoSlug: null, totalDownloads: null, error: res.error };
  return {
    exists: true,
    version: res.data.version ?? null,
    repoSlug: repoSlugFromUrl(res.data.source_code_uri) ?? repoSlugFromUrl(res.data.homepage_uri),
    totalDownloads: Number.isSafeInteger(res.data.downloads) && res.data.downloads >= 0 ? res.data.downloads : null,
  };
}

async function fetchMonthlyDownloads(
  fetchFn: FetchFn, registry: Registry, name: string, now: Date,
): Promise<{ monthly: number | null; note?: string; error?: string }> {
  const enc = encodeURIComponent;
  if (registry === "npm") {
    const res = await getJson<any>(fetchFn, `https://api.npmjs.org/downloads/point/last-month/${enc(name)}`);
    if (!res.ok || !Number.isSafeInteger(res.data?.downloads) || res.data.downloads < 0) {
      return { monthly: null, error: res.error ?? "npm downloads API returned no count" };
    }
    return { monthly: res.data.downloads, note: `npm last-month ${res.data.start} to ${res.data.end}` };
  }
  if (registry === "pypi") {
    const res = await getJson<any>(fetchFn, `https://pypistats.org/api/packages/${enc(name.toLowerCase())}/recent`);
    if (!res.ok || !Number.isSafeInteger(res.data?.data?.last_month) || res.data.data.last_month < 0) {
      return { monthly: null, error: res.error ?? "pypistats returned no count (new/low-volume packages may be absent)" };
    }
    return { monthly: res.data.data.last_month, note: "pypistats last_month (excludes known mirrors)" };
  }
  if (registry === "crates") {
    const res = await getJson<any>(fetchFn, `https://crates.io/api/v1/crates/${enc(name)}/downloads`);
    if (!res.ok || !res.data) return { monthly: null, error: res.error ?? "crates.io downloads API failed" };
    const rows: Array<{ date: string; downloads: number }> = [
      ...(res.data.version_downloads ?? []),
      ...(res.data.meta?.extra_downloads ?? []),
    ];
    if (rows.length === 0) return { monthly: null, error: "crates.io daily series empty" };
    if (rows.some(r => typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) ||
      !Number.isFinite(Date.parse(r.date)) || new Date(Date.parse(r.date)).toISOString().slice(0,10) !== r.date ||
      !Number.isSafeInteger(r.downloads) || r.downloads < 0))
      return {monthly:null,error:"Invalid crates.io download series"};
    const latest = rows.map((r) => r.date).sort().at(-1)!;
    const age = now.getTime()-Date.parse(latest);
    if (age < 0 || age > 7*86_400_000) return {monthly:null,error:"crates.io download series is stale or future-dated"};
    const cutoff = new Date(Date.parse(latest) - 29 * 86_400_000).toISOString().slice(0, 10);
    const monthly = rows.filter((r) => r.date >= cutoff && r.date <= latest)
      .reduce((s, r) => s + r.downloads, 0);
    if (!Number.isSafeInteger(monthly)) return {monthly:null,error:"Invalid crates.io monthly count"};
    return { monthly, note: `crates.io daily downloads summed ${cutoff} to ${latest}` };
  }
  // RubyGems publishes total downloads only; there is no public monthly series.
  return { monthly: null, note: "RubyGems has no public monthly-download API; total downloads shown instead and excluded from the monthly total" };
}

export async function fetchPackage(
  fetchFn: FetchFn,
  registry: Registry,
  name: string,
  opts: { source: "explicit" | "discovered"; allowedRepos: ReadonlySet<string>; now: Date; verifiedMeta?: RegistryMeta },
): Promise<PackageEvidence | null> {
  const meta = opts.verifiedMeta ?? await fetchMeta(fetchFn, registry, name);
  if (!meta.exists) {
    if (opts.source === "explicit") {
      return {
        registry, name, source: opts.source, repoFullName: null, version: null,
        monthlyDownloads: null, totalDownloads: null,
        evidenceUrl: packagePageUrl(registry, name),
        error: meta.error ?? `package not found on ${registry}`,
      };
    }
    return null; // discovery candidate simply does not exist
  }
  if (!meta.repoSlug || !opts.allowedRepos.has(meta.repoSlug)) {
    return opts.source === "explicit" ? {
      registry, name, source: opts.source, repoFullName: null, version: null,
      monthlyDownloads: null, totalDownloads: null,
      evidenceUrl: packagePageUrl(registry, name),
      error: "Unverified package attribution: registry source metadata does not match an owned non-fork, non-archived repository; excluded from eligibility metrics.",
    } : null;
  }
  const dl = await fetchMonthlyDownloads(fetchFn, registry, name, opts.now);
  return {
    registry, name, source: opts.source, repoFullName: meta.repoSlug,
    version: meta.version,
    monthlyDownloads: dl.monthly,
    totalDownloads: meta.totalDownloads,
    evidenceUrl: packagePageUrl(registry, name),
    note: dl.note,
    error: dl.error,
  };
}

/** Discover packages whose registry metadata points back at one of the user's
 *  repos. A same-named package owned by someone else is never claimed. */
export async function discoverPackages(
  fetchFn: FetchFn, repos: GitHubRepo[], now: Date, warnings: string[],
): Promise<PackageEvidence[]> {
  const found: PackageEvidence[] = [];
  const seen = new Set<string>();
  for (const repo of repos) {
    for (const registry of REGISTRIES) {
      const candidate = registry === "npm" ? repo.name.toLowerCase() : repo.name;
      const key = packageKey(registry, candidate);
      if (seen.has(key)) continue;
      seen.add(key);
      const meta = await fetchMeta(fetchFn, registry, candidate);
      if (!meta.exists) continue;
      if (meta.repoSlug !== repo.full_name.toLowerCase()) {
        warnings.push(
          `${registry} package "${candidate}" exists but its metadata points to ${meta.repoSlug ?? "no GitHub repo"}, not ${repo.full_name} — not counted. Verify the registry source metadata before claiming adoption.`,
        );
        continue;
      }
      const pkg = await fetchPackage(fetchFn, registry, candidate, {
        source: "discovered", allowedRepos: new Set([repo.full_name.toLowerCase()]), now, verifiedMeta: meta,
      });
      if (pkg) found.push(pkg);
    }
  }
  return found;
}
