// Journey check: a change to app code updates a user journey, or the PR says why not; and every
// journey names tests that exist. Config (from the trusted judge.json):
//   "journeys": { "dir": "docs/journeys", "app_paths": ["frontend/src/**"],
//                 "reason_marker": "Journey not changed because:", "ignore": ["_example.md"] }

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { changedFiles, matches } from "./integrity.mjs";

/** The text after the marker in the PR body: same line, or the next non-empty line before a heading. */
export function reasonFrom(body, marker) {
	const lines = String(body ?? "").replace(/\r/g, "").split("\n");
	const i = lines.findIndex((l) => l.trim().startsWith(marker));
	if (i < 0) return "";
	const same = lines[i].trim().slice(marker.length).trim();
	if (same) return same;
	for (const l of lines.slice(i + 1)) {
		if (/^\s*#/.test(l)) return "";
		if (l.trim() && !l.trim().startsWith("<!--")) return l.trim();
	}
	return "";
}

export function journeyCheck(repo, base, head, cfg, prBody) {
	const j = cfg.journeys;
	if (!j) return undefined;
	const ignore = j.ignore ?? ["_example.md"];
	const problems = [];

	const changed = changedFiles(repo, base, head);
	const appChanged = changed.filter((f) => matches(f.path, j.app_paths ?? []));
	const journeyChanged = changed.filter((f) => f.path.startsWith(`${j.dir}/`) && !ignore.some((x) => f.path.endsWith(x)));
	if (appChanged.length && !journeyChanged.length) {
		const reason = reasonFrom(prBody, j.reason_marker ?? "Journey not changed because:");
		if (!reason) {
			problems.push(`app code changed (${appChanged.slice(0, 3).map((f) => f.path).join(", ")}${appChanged.length > 3 ? ", …" : ""}) but no journey changed, and the PR body gives no reason after "${j.reason_marker ?? "Journey not changed because:"}"`);
		}
	}

	const dir = join(repo, j.dir);
	if (existsSync(dir)) {
		for (const f of readdirSync(dir).filter((x) => x.endsWith(".md") && !ignore.includes(x))) {
			const text = readFileSync(join(dir, f), "utf8");
			const line = text.split("\n").find((l) => /^\s*Covered by:/i.test(l));
			if (!line) {
				problems.push(`${j.dir}/${f}: no "Covered by:" line`);
				continue;
			}
			const paths = line.replace(/^\s*Covered by:/i, "").split(/[,\s]+/).map((p) => p.trim()).filter(Boolean);
			if (!paths.length) problems.push(`${j.dir}/${f}: "Covered by:" names no test`);
			for (const p of paths) {
				const ok = existsSync(join(repo, p)) || (cfg.app_dir && existsSync(join(repo, cfg.app_dir, p)));
				if (!ok) problems.push(`${j.dir}/${f}: covered-by test ${p} does not exist`);
			}
		}
	}
	return problems;
}
