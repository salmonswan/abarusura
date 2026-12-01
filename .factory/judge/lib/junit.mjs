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
	for (const c of cases) {
		const body = c[2] ?? "";
		const name = /name="([^"]*)"/.exec(c[0])?.[1] ?? "?";
		const cls = /classname="([^"]*)"/.exec(c[0])?.[1] ?? "";
		if (/<(failure|error)\b/.test(body)) {
			failures++;
			if (failed.length < 20) failed.push(cls ? `${cls} > ${name}` : name);
		} else if (/<skipped\b/.test(body)) skipped++;
	}
	return { tests: cases.length, failures, skipped, failed };
}
