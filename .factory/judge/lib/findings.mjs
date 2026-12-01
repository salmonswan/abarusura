// Normalises scanner output into one finding shape and compares it with the baseline.
// Finding: { tool, id, severity, location, title, fingerprint }
// severity: "critical" | "high" | "medium" | "low" | "info"

import { existsSync, readFileSync } from "node:fs";

const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8") || "null") : undefined);
const RANK = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
export const atLeast = (sev, min) => (RANK[sev] ?? 0) >= (RANK[min] ?? 0);

function cvssToSeverity(score) {
	const s = Number(score);
	if (!Number.isFinite(s)) return undefined;
	return s >= 9 ? "critical" : s >= 7 ? "high" : s >= 4 ? "medium" : s > 0 ? "low" : "info";
}
function wordSeverity(w) {
	const x = String(w ?? "").toLowerCase();
	if (["critical"].includes(x)) return "critical";
	if (["high", "error"].includes(x)) return "high";
	if (["moderate", "medium", "warning"].includes(x)) return "medium";
	if (["low", "info", "note"].includes(x)) return "low";
	return undefined;
}

/** gitleaks JSON report (array). Every leak is critical. */
export function fromGitleaks(path) {
	const data = readJson(path);
	if (data === undefined) return undefined;
	return (data ?? []).map((l) => ({
		tool: "gitleaks",
		id: l.RuleID,
		severity: "critical",
		location: `${l.File}:${l.StartLine}`,
		title: `${l.Description ?? "secret"} (${l.RuleID})`,
		// Commit-independent, so a baseline survives rebases.
		fingerprint: `gitleaks:${l.RuleID}:${l.File}:${l.Fingerprint?.split(":").pop() ?? l.StartLine}`,
	}));
}

/** osv-scanner v2 JSON. */
export function fromOsv(path) {
	const data = readJson(path);
	if (data === undefined) return undefined;
	const out = [];
	for (const r of data?.results ?? []) {
		for (const p of r.packages ?? []) {
			const groupMax = {};
			for (const g of p.groups ?? []) for (const id of g.ids ?? []) groupMax[id] = g.max_severity;
			for (const v of p.vulnerabilities ?? []) {
				const sev = cvssToSeverity(groupMax[v.id]) ?? wordSeverity(v.database_specific?.severity) ?? "medium";
				out.push({
					tool: "osv-scanner",
					id: v.id,
					severity: sev,
					location: `${p.package.name}@${p.package.version} (${r.source?.path?.split("/").slice(-2).join("/") ?? "lockfile"})`,
					title: v.summary ?? v.id,
					fingerprint: `osv:${v.id}:${p.package.ecosystem ?? ""}:${p.package.name}`,
				});
			}
		}
	}
	return out;
}

/** Licence data from the same osv-scanner report: [{ name, version, licences: [] }] */
export function licencesFromOsv(path) {
	const data = readJson(path);
	if (data === undefined) return undefined;
	const out = [];
	for (const r of data?.results ?? []) {
		for (const p of r.packages ?? []) {
			if (p.licenses) out.push({ name: p.package.name, version: p.package.version, licences: p.licenses });
		}
	}
	return { packages: out, summary: data?.license_summary ?? [] };
}

/** semgrep JSON. */
export function fromSemgrep(path) {
	const data = readJson(path);
	if (data === undefined) return undefined;
	return (data?.results ?? []).map((r) => ({
		tool: "semgrep",
		id: r.check_id,
		severity: wordSeverity(r.extra?.severity) ?? "medium",
		location: `${r.path}:${r.start?.line}`,
		title: (r.extra?.message ?? r.check_id).split("\n")[0].slice(0, 200),
		// Line numbers move; the matched code does not (usually).
		fingerprint: `semgrep:${r.check_id}:${r.path}:${(r.extra?.lines ?? "").trim().replace(/\s+/g, " ").slice(0, 120)}`,
	}));
}

/** "directus/directus:12.7.0@sha256:..." -> "directus/directus" */
export function imageName(ref) {
	const noDigest = String(ref ?? "").split("@")[0];
	const lastSlash = noDigest.lastIndexOf("/");
	const colon = noDigest.indexOf(":", lastSlash + 1);
	return colon >= 0 ? noDigest.slice(0, colon) : noDigest;
}

/** trivy JSON (fs, config or image). */
export function fromTrivy(path) {
	const data = readJson(path);
	if (data === undefined) return undefined;
	const out = [];
	for (const r of data?.Results ?? []) {
		for (const v of r.Vulnerabilities ?? []) {
			out.push({
				tool: "trivy",
				id: v.VulnerabilityID,
				severity: wordSeverity(v.Severity) ?? "medium",
				location: `${data.ArtifactName ?? ""} ${v.PkgName}@${v.InstalledVersion}`.trim(),
				title: v.Title ?? v.VulnerabilityID,
				// Keyed to the image name without tag or digest, so a CVE still present after an image
				// upgrade matches its accepted baseline entry; only genuinely new ones block.
				// No package version either: a rebuild that bumps a package which is still vulnerable to
				// the same CVE is the same accepted finding, not a new one.
				fingerprint: `trivy:${v.VulnerabilityID}:${imageName(data.ArtifactName ?? r.Target)}:${v.PkgName}`,
			});
		}
		for (const m of r.Misconfigurations ?? []) {
			if (m.Status === "PASS") continue;
			out.push({
				tool: "trivy",
				id: m.ID,
				severity: wordSeverity(m.Severity) ?? "medium",
				location: r.Target,
				title: m.Title ?? m.ID,
				fingerprint: `trivy:${m.ID}:${r.Target}`,
			});
		}
	}
	return out;
}

/** Split findings into new (not in baseline) and known; list baseline entries no longer found. */
export function compareWithBaseline(findings, baseline) {
	const known = new Set(baseline?.findings?.map((f) => f.fingerprint) ?? []);
	const seen = new Set(findings.map((f) => f.fingerprint));
	return {
		fresh: findings.filter((f) => !known.has(f.fingerprint)),
		known: findings.filter((f) => known.has(f.fingerprint)),
		fixed: (baseline?.findings ?? []).filter((f) => !seen.has(f.fingerprint)),
	};
}
