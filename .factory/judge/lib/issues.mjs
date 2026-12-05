// Analyzer issues (flutter analyze, ruff): read from a command's log, fingerprinted without line
// numbers (tool, file, rule, message), and compared with the baseline from the base branch, so
// only issues a PR adds block it. The baseline only shrinks, like the findings baseline.

import { createHash } from "node:crypto";

const LINE_FORMATS = {
	// "   error • Undefined name 'x' • lib/main.dart:12:3 • undefined_identifier"
	"flutter-analyze": /^\s*(error|warning|info)\s+•\s+(.+?)\s+•\s+(\S+?):\d+:\d+\s+•\s+(\S+)\s*$/,
	// "src/app.py:12:3: F401 [*] `os` imported but unused"
	ruff: /^(\S+?):\d+:\d+:\s+([A-Z]+\d+)\s+(?:\[\*\]\s+)?(.+)$/,
	// "Would reformat: src/app.py"
	"ruff-format": /^Would reformat: (\S+)$/,
};

/** Issues in a command's output. Flutter infos are left out: they never fail the analyzer. */
export function readIssues(tool, log, dir = ".") {
	const at = (f) => (dir && dir !== "." ? `${dir.replace(/\/$/, "")}/${f}` : f);
	const re = LINE_FORMATS[tool];
	if (!re) throw new Error(`unknown issue format: ${tool}`);
	const out = [];
	// Colour codes out first: some tools colour their output even when told not to.
	for (const line of log.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").split("\n")) {
		const m = re.exec(line);
		if (!m) continue;
		if (tool === "flutter-analyze") {
			if (m[1] === "info") continue;
			out.push({ tool, severity: m[1], file: at(m[3]), rule: m[4], message: m[2] });
		} else if (tool === "ruff-format") out.push({ tool, severity: "error", file: at(m[1]), rule: "format", message: "not formatted" });
		else out.push({ tool, severity: "error", file: at(m[1]), rule: m[2], message: m[3] });
	}
	return out.map((i) => ({ ...i, fingerprint: createHash("sha256").update(`${i.tool}|${i.file}|${i.rule}|${i.message}`).digest("hex").slice(0, 16) }));
}

/** Issues beyond what the baseline allows (counted per fingerprint: two equal issues need two entries). */
export function newIssues(current, baseline) {
	const allowed = new Map();
	for (const b of baseline ?? []) allowed.set(b.fingerprint, (allowed.get(b.fingerprint) ?? 0) + 1);
	const fresh = [];
	for (const i of current) {
		const left = allowed.get(i.fingerprint) ?? 0;
		if (left > 0) allowed.set(i.fingerprint, left - 1);
		else fresh.push(i);
	}
	return fresh;
}

/** A new baseline from current issues, or a shrunk one: keep old entries still present, add none. */
export function issuesBaseline(current, shrinkFrom) {
	const strip = ({ tool, severity, file, rule, message, fingerprint }) => ({ tool, severity, file, rule, message, fingerprint });
	if (!shrinkFrom) return { created: new Date().toISOString(), note: "Analyzer issues accepted when the judge was installed. Only new issues block a PR; this list should only shrink.", issues: current.map(strip) };
	const counts = new Map();
	for (const i of current) counts.set(i.fingerprint, (counts.get(i.fingerprint) ?? 0) + 1);
	const kept = [];
	for (const b of shrinkFrom.issues) {
		const n = counts.get(b.fingerprint) ?? 0;
		if (n > 0) {
			kept.push(b);
			counts.set(b.fingerprint, n - 1);
		}
	}
	return { ...shrinkFrom, updated: new Date().toISOString(), issues: kept };
}
