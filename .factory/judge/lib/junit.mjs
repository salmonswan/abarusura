// Minimal JUnit XML reader: counts tests, failures, errors and skipped. Enough to judge, and
// to catch a runner that exits 0 without running anything.

import { existsSync, readFileSync } from "node:fs";

export function readJunit(path) {
	if (!existsSync(path)) return undefined;
	const xml = readFileSync(path, "utf8");
	const cases = [...xml.matchAll(/<testcase\b[^>]*?(\/>|>([\s\S]*?)<\/testcase>)/g)];
	let failures = 0;
	let skipped = 0;
	const failed = [];
	const failedIds = []; // every failing test as "classname::name" (quarantine matching)
	const passedIds = [];
	for (const c of cases) {
		const body = c[2] ?? "";
		const name = /\sname="([^"]*)"/.exec(c[0])?.[1] ?? "?"; // not the "name=" inside "classname="
		const cls = /classname="([^"]*)"/.exec(c[0])?.[1] ?? "";
		const id = cls ? `${cls}::${name}` : name;
		if (/<(failure|error)\b/.test(body)) {
			failures++;
			failedIds.push(id);
			if (failed.length < 20) failed.push(cls ? `${cls} > ${name}` : name);
		} else if (/<skipped\b/.test(body)) skipped++;
		else passedIds.push(id);
	}
	return { tests: cases.length, failures, skipped, failed, failedIds, passedIds };
}
