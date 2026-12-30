import { getJson, type FetchFn } from "./http.ts";
import type { DependentEvidence, PackageEvidence, Registry, ScorecardEvidence } from "./types.ts";

const ECOSYSTEME_REGISTRY: Record<Registry, string> = {
  npm: "npmjs.org",
  pypi: "pypi.org",
  crates: "crates.io",
  rubygems: "rubygems.org",
};

const DEPSDEV_SYSTEM: Partial<Record<Registry, string>> = {
  npm: "npm",
  pypi: "pypi",
  crates: "cargo",
  // rubygems is not covered by the deps.dev dependents API (verified 2026-12-30).
};

export function dependentsEvidenceUrl(pkg: PackageEvidence): string {
  if (pkg.repoFullName) return `https://github.com/${pkg.repoFullName}/network/dependents`;
  return `https://packages.ecosyste.ms/registries/${ECOSYSTEME_REGISTRY[pkg.registry]}/packages/${encodeURIComponent(pkg.name)}`;
}

/** Dependent repos/packages per package from ecosyste.ms, cross-checked with
 *  deps.dev where that API covers the ecosystem. Nulls stay null (UNKNOWN). */
export async function fetchDependents(
  fetchFn: FetchFn, pkg: PackageEvidence,
): Promise<DependentEvidence> {
  const base: DependentEvidence = {
    registry: pkg.registry, name: pkg.name,
    dependentRepos: null, dependentPackages: null,
    depsDevDependentPackages: null,
    evidenceUrl: dependentsEvidenceUrl(pkg),
  };
  if (!pkg.repoFullName) {
    base.error = "Unverified package attribution; dependent metrics excluded.";
    return base;
  }
  const eco = await getJson<any>(
    fetchFn,
    `https://packages.ecosyste.ms/api/v1/registries/${ECOSYSTEME_REGISTRY[pkg.registry]}/packages/${encodeURIComponent(pkg.name)}`,
  );
  if (eco.ok && eco.data) {
    base.dependentRepos = typeof eco.data.dependent_repos_count === "number" ? eco.data.dependent_repos_count : null;
    base.dependentPackages = typeof eco.data.dependent_packages_count === "number" ? eco.data.dependent_packages_count : null;
  } else if (eco.status !== 404) {
    base.error = `ecosyste.ms: ${eco.error ?? eco.status}`;
  }

  const system = DEPSDEV_SYSTEM[pkg.registry];
  if (system && pkg.version) {
    const dd = await getJson<any>(
      fetchFn,
      `https://api.deps.dev/v3alpha/systems/${system}/packages/${encodeURIComponent(pkg.name)}/versions/${encodeURIComponent(pkg.version)}:dependents`,
    );
    if (dd.ok && typeof dd.data?.dependentCount === "number") {
      base.depsDevDependentPackages = dd.data.dependentCount;
    }
  }
  return base;
}

/** OpenSSF Scorecard for a repo. This is NOT the criticality score; it is
 *  reported only as a maintenance/security signal. */
export async function fetchScorecard(
  fetchFn: FetchFn, fullName: string,
): Promise<ScorecardEvidence | null> {
  const res = await getJson<any>(
    fetchFn,
    `https://api.securityscorecards.dev/projects/github.com/${fullName}`,
  );
  if (!res.ok || typeof res.data?.score !== "number") return null;
  return { fullName, score: res.data.score, date: res.data.date ?? null };
}
