#!/usr/bin/env node
// The verdict: reads the run results, scanner reports and the diff, and decides pass or fail.
// Runs only trusted code (this file comes from the base branch) on data from the PR.
//
//   node verdict.mjs --repo . --base origin/main --head HEAD --config <trusted judge.json>
//        --baseline <trusted baseline.json> --results results --labels "a,b" --out results/judge
//   node verdict.mjs baseline --scan results/scan --out .factory/baseline.json

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { atLeast, compareWithBaseline, fromGitleaks, fromOsv, fromSemgrep, fromTrivy, licencesFromOsv } from "./lib/findings.mjs";
import { protectedChanges, testIntegrity } from "./lib/integrity.mjs";
import { journeyCheck } from "./lib/journeys.mjs";
import { readJunit } from "./lib/junit.mjs";
import { issuesBaseline, newIssues, readIssues } from "./lib/issues.mjs";
import { classify } from "./lib/licences.mjs";

export const DEFAULT_TEST_GLOBS = ["**/*.test.*", "**/*.spec.*", "**/test_*.py", "**/*_test.py", "**/*_test.go", "**/e2e/**", "**/tests/**", "**/test/**", "**/__tests__/**"];
export const DEFAULT_PROTECTED = [
	".github/**", ".factory/**", ".pi/**", ".claude/**", ".agents/**", ".omp/**", ".mcp.json", ".cursor/**", ".vscode/**", ".devcontainer/**",
	".husky/**", ".githooks/**", "lefthook.yml", ".pre-commit-config.yaml", "AGENTS.md", "AGENTS.override.md", "CLAUDE.md",
	"**/playwright.config.*", "**/vitest.config.*", "**/vite.config.*", "**/jest.config.*", "**/pytest.ini", "**/conftest.py", "**/.nvmrc", "**/.npmrc",
	"**/.semgrepignore", "**/.gitleaks.toml", "**/.gitleaksignore", "**/.trivyignore", "**/osv-scanner.toml",
];

/** One report per image the scan was asked to cover (listed in images.txt by scan.sh). */
function imageReports(scanDir, images) {
	const manifest = join(scanDir, "images.txt");
	const list = existsSync(manifest) ? readFileSync(manifest, "utf8").split("\n").filter(Boolean) : images;
	return list.map((_, i) => join(scanDir, `trivy-image-${i + 1}.json`));
}

function scanFindings(scanDir, images = []) {
	const reports = {
		secrets: fromGitleaks(join(scanDir, "gitleaks.json")),
		dependencies: fromOsv(join(scanDir, "osv.json")),
		static: fromSemgrep(join(scanDir, "semgrep.json")),
		containers: [fromTrivy(join(scanDir, "trivy-config.json")), ...imageReports(scanDir, images).map((p) => fromTrivy(p))],
	};
	const missing = [];
	for (const k of ["secrets", "dependencies", "static"]) if (reports[k] === undefined) missing.push(k);
	if (reports.containers.some((r) => r === undefined)) missing.push("containers");
	return {
		missing,
		byCheck: {
			secrets: reports.secrets ?? [],
			dependencies: reports.dependencies ?? [],
			static: reports.static ?? [],
			containers: reports.containers.flatMap((r) => r ?? []),
		},
	};
}

function baselineCmd(argv) {
	const { values } = parseArgs({ args: argv, options: { scan: { type: "string" }, out: { type: "string" }, config: { type: "string" }, "shrink-from": { type: "string" } } });
	const cfg = values.config ? JSON.parse(readFileSync(values.config, "utf8")) : {};
	const { missing, byCheck } = scanFindings(values.scan, cfg.images ?? []);
	if (missing.length) console.error(`Warning: no report for ${missing.join(", ")}; the baseline does not cover them.`);
	const current = Object.values(byCheck).flat();
	if (values["shrink-from"]) {
		// Shrink only: keep the old entries that are still found, never add one. A check whose report
		// is missing keeps all its entries (a scan that did not run proves nothing).
		const old = JSON.parse(readFileSync(values["shrink-from"], "utf8"));
		const seen = new Set(current.map((f) => f.fingerprint));
		const skipped = new Set(missing.map((m) => ({ secrets: "gitleaks", dependencies: "osv-scanner", static: "semgrep", containers: "trivy" })[m]));
		const kept = old.findings.filter((f) => seen.has(f.fingerprint) || skipped.has(f.tool));
		writeFileSync(values.out, `${JSON.stringify({ ...old, updated: new Date().toISOString(), findings: kept }, null, 2)}\n`);
		console.log(`Baseline: ${old.findings.length - kept.length} fixed finding(s) removed, ${kept.length} kept, none added.`);
		return;
	}
	const findings = current.map(({ tool, id, severity, location, title, fingerprint }) => ({ tool, id, severity, location, title, fingerprint }));
	writeFileSync(values.out, `${JSON.stringify({ created: new Date().toISOString(), note: "Findings accepted when the judge was installed. This list should only shrink.", findings }, null, 2)}\n`);
	console.log(`Baseline: ${findings.length} finding(s) written to ${values.out}`);
}

/**
 * The quarantine (.factory/quarantine.json, read from the base branch, never from the PR): tests
 * known to fail on the base. Entries are exact ids ("classname::name") or a whole module
 * ("classname::*"). A quarantined failure does not block; any other failure does.
 */
export function quarantined(q) {
	const exact = new Set();
	const modules = [];
	for (const t of q?.tests ?? []) (t.id.endsWith("::*") ? modules.push(t.id.slice(0, -1)) : exact.add(t.id));
	return (id) => exact.has(id) || modules.some((m) => id.startsWith(m));
}

/**
 * Write the quarantine from a JUnit report of the base branch (every failing test, with a reason),
 * or shrink an existing one (--shrink-from): keep only entries that still fail, never add.
 */
export function quarantineFrom(junitPath, opts) {
	const j = readJunit(junitPath);
	if (!j) throw new Error(`no test report at ${junitPath}`);
	const failing = new Set(j.failedIds);
	if (opts.shrinkFrom) {
		const old = opts.shrinkFrom;
		const kept = old.tests.filter((t) => t.id.endsWith("::*") || failing.has(t.id) || !j.passedIds.includes(t.id));
		return { q: { ...old, updated: new Date().toISOString(), tests: kept }, removed: old.tests.length - kept.length };
	}
	const since = new Date().toISOString().slice(0, 10);
	return { q: { created: new Date().toISOString(), note: "Tests failing on the base branch when the judge was installed. A listed test does not block a PR; this list should only shrink.", tests: j.failedIds.sort().map((id) => ({ id, reason: opts.reason, since })) }, removed: 0 };
}

/** Write (or shrink) .factory/issues-baseline.json from the analyzer logs of a run on the base branch. */
function issuesBaselineCmd(argv) {
	const { values } = parseArgs({ args: argv, options: { config: { type: "string" }, results: { type: "string", default: "results" }, out: { type: "string" }, "shrink-from": { type: "string" } } });
	const cfg = JSON.parse(readFileSync(values.config, "utf8"));
	const current = [];
	for (const c of (cfg.commands ?? []).filter((x) => x.issues)) {
		const f = join(values.results, "exec", `${c.key}.log`);
		if (existsSync(f)) current.push(...readIssues(c.issues, readFileSync(f, "utf8"), c.dir));
	}
	const shrinkFrom = values["shrink-from"] ? JSON.parse(readFileSync(values["shrink-from"], "utf8")) : undefined;
	const b = issuesBaseline(current, shrinkFrom);
	writeFileSync(values.out, `${JSON.stringify(b, null, 2)}\n`);
	console.log(shrinkFrom ? `Issues baseline: ${shrinkFrom.issues.length - b.issues.length} fixed issue(s) removed, ${b.issues.length} kept, none added.` : `Issues baseline: ${b.issues.length} issue(s) written to ${values.out}`);
}

function quarantineCmd(argv) {
	const { values } = parseArgs({ args: argv, options: { junit: { type: "string" }, out: { type: "string" }, reason: { type: "string", default: "failing on the base branch at takeover" }, "shrink-from": { type: "string" } } });
	const shrinkFrom = values["shrink-from"] ? JSON.parse(readFileSync(values["shrink-from"], "utf8")) : undefined;
	const { q, removed } = quarantineFrom(values.junit, { reason: values.reason, shrinkFrom });
	writeFileSync(values.out, `${JSON.stringify(q, null, 2)}\n`);
	console.log(shrinkFrom ? `Quarantine: ${removed} test(s) that pass now removed, ${q.tests.length} kept, none added.` : `Quarantine: ${q.tests.length} failing test(s) written to ${values.out}`);
}

export function decide(opts) {
	const { repo, base, head, cfg, baseline, results, labels, prBody = "", quarantine, issues: issuesBase } = opts;
	const isQuarantined = quarantined(quarantine);
	const checks = [];
	const warnings = [];
	const add = (name, status, detail, items = []) => checks.push({ name, status, detail, items });

	// 1. The project's own commands.
	for (const c of cfg.commands ?? []) {
		const exitFile = join(results, "exec", `${c.key}.exit`);
		if (!existsSync(exitFile)) {
			add(c.key, "fail", "did not run (no result): a check that did not run proves nothing");
			continue;
		}
		const code = Number(readFileSync(exitFile, "utf8").trim());
		const tail = existsSync(join(results, "exec", `${c.key}.log`)) ? readFileSync(join(results, "exec", `${c.key}.log`), "utf8").trim().split("\n").slice(-15) : [];
		if (c.issues) {
			// Analyzer: only issues beyond the base branch's baseline block.
			const log = existsSync(join(results, "exec", `${c.key}.log`)) ? readFileSync(join(results, "exec", `${c.key}.log`), "utf8") : "";
			const cur = readIssues(c.issues, log, c.dir);
			const fresh = newIssues(cur, (issuesBase?.issues ?? []).filter((b) => b.tool === c.issues));
			if (fresh.length) add(c.key, "fail", `${fresh.length} new issue(s)${cur.length > fresh.length ? ` (and ${cur.length - fresh.length} existing, in the baseline)` : ""}`, fresh.slice(0, 20).map((i) => `${i.file}: ${i.rule} ${i.message}`));
			else if (code !== 0 && !cur.length) add(c.key, "fail", `exit ${code} with no issues listed: the analyzer itself failed`, tail);
			else add(c.key, "pass", cur.length ? `${cur.length} existing issue(s) in the baseline, none new` : "no issues");
			continue;
		}
		if (c.junit) {
			const j = readJunit(join(repo, c.junit));
			if (!j) add(c.key, "fail", `exit ${code}; no test report at ${c.junit}`, tail);
			else if (j.tests === 0 && c.allowNoTests && code === 0) add(c.key, "pass", "no tests affected by this change (selection)");
			else if (j.tests === 0) add(c.key, "fail", `exit ${code}; the report holds no tests`, tail);
			else {
				const unknown = j.failedIds.filter((id) => !isQuarantined(id));
				const known = j.failures - unknown.length;
				// A non-zero exit with no failing test means the runner itself broke: that blocks.
				if (unknown.length || (code !== 0 && j.failures === 0)) add(c.key, "fail", `exit ${code}; ${unknown.length} of ${j.tests} failed${known ? ` (and ${known} known failure(s) in quarantine)` : ""}`, unknown.length ? unknown.slice(0, 20) : tail);
				else add(c.key, "pass", `${j.tests - j.failures - j.skipped} tests passed${j.skipped ? `, ${j.skipped} skipped` : ""}${known ? `, ${known} known failure(s) in quarantine` : ""}`);
				const nowPassing = (quarantine?.tests ?? []).filter((t) => !t.id.endsWith("::*") && j.passedIds.includes(t.id)).map((t) => t.id);
				if (nowPassing.length) warnings.push(`${c.key}: ${nowPassing.length} quarantined test(s) now pass and can leave the quarantine: ${nowPassing.slice(0, 10).join(", ")}`);
			}
		} else add(c.key, code === 0 ? "pass" : "fail", `exit ${code}`, code === 0 ? [] : tail);
	}

	// 2. Test integrity and protected paths.
	const testGlobs = cfg.test_globs ?? DEFAULT_TEST_GLOBS;
	const integrity = testIntegrity(repo, base, head, testGlobs);
	if (!integrity.length) add("test integrity", "pass", "no test weakened, skipped or deleted");
	else if (labels.includes("tests-changed-ok")) add("test integrity", "pass", `${integrity.length} change(s) accepted by label tests-changed-ok`, integrity.map((f) => `${f.path}${f.line ? `:${f.line}` : ""}: ${f.message}`));
	else add("test integrity", "fail", `${integrity.length} change(s) weaken tests; a person can accept them with the label tests-changed-ok`, integrity.map((f) => `${f.path}${f.line ? `:${f.line}` : ""}: ${f.message}`));

	const prot = protectedChanges(repo, base, head, cfg.protected ?? DEFAULT_PROTECTED);
	if (!prot.length) add("protected paths", "pass", "none changed");
	else if (labels.includes("gate-4-approved")) add("protected paths", "pass", `${prot.length} change(s) approved by label gate-4-approved`, prot.map((f) => `${f.path}: ${f.message}`));
	else add("protected paths", "fail", `${prot.length} change(s) need a second named approval (label gate-4-approved)`, prot.map((f) => `${f.path}: ${f.message}`));

	// Journeys: app changes update a journey or say why not; every journey names existing tests.
	const jp = journeyCheck(repo, base, head, cfg, prBody);
	if (jp !== undefined) add("journeys", jp.length ? "fail" : "pass", jp.length ? `${jp.length} problem(s)` : "journeys up to date and covered by existing tests", jp);

	// 3. Scanners, compared with the baseline from the base branch.
	const scanDir = join(results, "scan");
	const { missing, byCheck } = scanFindings(scanDir, cfg.images ?? []);
	const thresholds = { secrets: "info", dependencies: "high", static: "high", containers: "high", ...(cfg.severity_threshold ?? {}) };
	const fixed = [];
	const newOnBase = [];
	// Findings on the base branch, scanned in the same run with the same databases.
	let baseFingerprints;
	if (opts.baseScan && existsSync(opts.baseScan)) {
		const b = scanFindings(opts.baseScan, cfg.images ?? []);
		baseFingerprints = Object.fromEntries(Object.entries(b.byCheck).filter(([k]) => !b.missing.includes(k)).map(([k, v]) => [k, new Set(v.map((f) => f.fingerprint))]));
	}
	for (const [check, all] of Object.entries(byCheck)) {
		if (missing.includes(check)) {
			add(check, "fail", "scanner report missing: a scan that did not run proves nothing");
			continue;
		}
		const cmp = compareWithBaseline(all, baseline);
		fixed.push(...cmp.fixed.filter((f) => byCheck[check] !== undefined && checkOf(f.tool) === check));
		// "New" means introduced by this PR: not accepted in the baseline and not already on the base
		// branch today. Advisories published since the baseline against what main already runs do not
		// block the PR; they are reported so they get their own issue.
		const onBase = baseFingerprints?.[check];
		const introduced = onBase ? cmp.fresh.filter((f) => !onBase.has(f.fingerprint)) : cmp.fresh;
		const alreadyOnBase = onBase ? cmp.fresh.filter((f) => onBase.has(f.fingerprint)) : [];
		const blocking = introduced.filter((f) => atLeast(f.severity, thresholds[check]));
		const minor = introduced.filter((f) => !atLeast(f.severity, thresholds[check]));
		for (const f of minor) warnings.push(`${check}: ${f.severity} ${f.id} at ${f.location}: ${f.title}`);
		const fmt = (f) => `${f.severity} ${f.id} at ${f.location}: ${f.title}`;
		for (const f of alreadyOnBase.filter((f) => atLeast(f.severity, thresholds[check]))) newOnBase.push({ check, ...f });
		const extra = [cmp.known.length ? `${cmp.known.length} known in the baseline` : "", alreadyOnBase.length ? `${alreadyOnBase.length} already on the base branch` : ""].filter(Boolean).join(", ");
		const whose = onBase ? "introduced by this PR" : "not in the baseline (the base branch was not scanned, so some may already be on it)";
		if (blocking.length) add(check, "fail", `${blocking.length} new finding(s) at or above ${thresholds[check]}, ${whose}`, blocking.map(fmt));
		else add(check, "pass", `no new findings at or above ${thresholds[check]}${extra ? ` (${extra})` : ""}`);
	}

	// 4. Licences.
	const lic = licencesFromOsv(join(scanDir, "osv.json"));
	if (!lic) add("licences", "fail", "no licence data (osv-scanner report missing)");
	else {
		const byClass = { refused: [], person: [], care: [] };
		for (const p of lic.packages) {
			const c = classify(p.licences);
			if (c !== "allowed") byClass[c].push(`${p.name}@${p.version}: ${p.licences.join(", ")}`);
		}
		for (const s of lic.summary ?? []) if (["care"].includes(classify([s.name]))) warnings.push(`licence ${s.name} used by ${s.count} package(s): file-level copyleft, allowed with care`);
		if (byClass.refused.length) add("licences", "fail", `${byClass.refused.length} package(s) under a refused licence`, byClass.refused);
		else if (byClass.person.length && !labels.includes("licence-ok")) add("licences", "fail", `${byClass.person.length} package(s) need a person's decision (label licence-ok, with the reason in the PR)`, byClass.person);
		else add("licences", "pass", byClass.person.length ? `${byClass.person.length} package(s) accepted by label licence-ok` : "all licences allowed", byClass.person);
	}

	// 5. SBOM (never blocks).
	const sbom = existsSync(join(scanDir, "sbom.cdx.json"));
	if (!sbom) warnings.push("no SBOM was produced");

	const notTested = [];
	if (!cfg.zap?.enabled) notTested.push("dynamic scan (OWASP ZAP) is not enabled for this repo");
	for (const n of cfg.not_tested ?? []) notTested.push(n);

	const pass = checks.every((c) => c.status === "pass");
	return { pass, checks, warnings, fixed, newOnBase, notTested, sbom };
}

function checkOf(tool) {
	return { gitleaks: "secrets", "osv-scanner": "dependencies", semgrep: "static", trivy: "containers" }[tool];
}

export function renderReport(v, meta) {
	const icon = (s) => (s === "pass" ? "✅" : "❌");
	const o = ["<!-- factory-judge -->", `## Factory judge: ${v.pass ? "✅ pass" : "❌ fail"}`, ""];
	o.push(`Judged \`${meta.head}\` against \`${meta.base}\` with the judge from the base branch.`, "");
	o.push("| Check | Result | Detail |", "|---|---|---|");
	for (const c of v.checks) o.push(`| ${c.name} | ${icon(c.status)} | ${c.detail.replace(/\|/g, "\\|")} |`);
	for (const c of v.checks.filter((c) => c.items.length)) {
		o.push("", `<details${c.status === "fail" ? " open" : ""}><summary>${c.name}</summary>`, "", ...c.items.slice(0, 40).map((i) => `- ${String(i).replace(/\r/g, "")}`), c.items.length > 40 ? `- … ${c.items.length - 40} more` : "", "</details>");
	}
	if (v.warnings.length) o.push("", "### Warnings (do not block)", "", ...v.warnings.slice(0, 30).map((w) => `- ${w}`));
	if (v.newOnBase?.length) o.push("", "### New advisories on the base branch (do not block this PR)", "", "Published since the baseline against what the base branch already runs. The factory raises an issue for them.", "", ...v.newOnBase.slice(0, 30).map((f) => `- ${f.severity} ${f.id} at ${f.location}: ${f.title}`));
	if (v.fixed.length) o.push("", "### Fixed since the baseline", "", `${v.fixed.length} baseline finding(s) are gone; run \`verdict.mjs baseline\` on the base branch to shrink the baseline.`);
	if (v.notTested.length) o.push("", "### Not tested", "", ...v.notTested.map((n) => `- ${n}`));
	o.push("", `Labels a person can add: \`tests-changed-ok\`, \`gate-4-approved\`, \`licence-ok\`. Logs and reports are in the workflow artifacts.`);
	return `${o.join("\n")}\n`;
}

async function main() {
	const argv = process.argv.slice(2);
	if (argv[0] === "baseline") return baselineCmd(argv.slice(1));
	if (argv[0] === "quarantine") return quarantineCmd(argv.slice(1));
	if (argv[0] === "issues-baseline") return issuesBaselineCmd(argv.slice(1));
	const { values } = parseArgs({
		args: argv,
		options: { repo: { type: "string", default: "." }, base: { type: "string" }, head: { type: "string", default: "HEAD" }, config: { type: "string" }, baseline: { type: "string" }, results: { type: "string", default: "results" }, labels: { type: "string", default: "" }, "pr-body-file": { type: "string" }, "base-scan": { type: "string" }, out: { type: "string", default: "results/judge" } },
	});
	const repo = resolve(values.repo);
	const cfg = JSON.parse(readFileSync(values.config, "utf8"));
	const baseline = values.baseline && existsSync(values.baseline) ? JSON.parse(readFileSync(values.baseline, "utf8")) : { findings: [] };
	// Trusted: next to the trusted judge.json from the base branch.
	const qFile = join(dirname(resolve(values.config)), "quarantine.json");
	const quarantine = existsSync(qFile) ? JSON.parse(readFileSync(qFile, "utf8")) : undefined;
	const iFile = join(dirname(resolve(values.config)), "issues-baseline.json");
	const issues = existsSync(iFile) ? JSON.parse(readFileSync(iFile, "utf8")) : undefined;
	const labels = values.labels.split(",").map((s) => s.trim()).filter(Boolean);
	const prBody = values["pr-body-file"] && existsSync(values["pr-body-file"]) ? readFileSync(values["pr-body-file"], "utf8") : "";
	const v = decide({ repo, base: values.base, head: values.head, cfg, baseline, results: resolve(repo, values.results), labels, prBody, quarantine, issues, baseScan: values["base-scan"] ? resolve(repo, values["base-scan"]) : undefined });
	const out = resolve(repo, values.out);
	mkdirSync(out, { recursive: true });
	const report = renderReport(v, { base: values.base, head: values.head });
	writeFileSync(join(out, "report.md"), report);
	writeFileSync(join(out, "verdict.json"), `${JSON.stringify(v, null, 2)}\n`);
	console.log(report);
	process.exitCode = v.pass ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) main();
