#!/usr/bin/env node
// Flutter's JSON test report (`flutter test --file-reporter=json:FILE`) to JUnit XML, so the
// judge lists each failing Flutter test and the quarantine works as for other stacks.
// Hidden "loading" pseudo-tests count only when they fail (a test file that does not compile).
//   node flutter-junit.mjs REPORT.json REPO_ROOT > junit.xml

import { readFileSync } from "node:fs";
import { relative } from "node:path";

export function flutterToJunit(text, root = "") {
	const suites = new Map();
	const tests = new Map();
	const errors = new Map();
	const done = [];
	for (const line of text.split("\n")) {
		if (!line.trim()) continue;
		let e;
		try {
			e = JSON.parse(line);
		} catch {
			continue;
		}
		if (e.type === "suite") suites.set(e.suite.id, e.suite.path);
		else if (e.type === "testStart") tests.set(e.test.id, e.test);
		else if (e.type === "error") errors.set(e.testID, `${errors.get(e.testID) ?? ""}${e.error}\n`);
		else if (e.type === "testDone") done.push(e);
	}
	const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	const cases = [];
	for (const d of done) {
		const t = tests.get(d.testID);
		if (!t || (d.hidden && d.result === "success")) continue;
		const path = suites.get(t.suiteID) ?? "unknown";
		const cls = (root ? relative(root, path) : path).replace(/\.dart$/, "").replace(/[/\\]/g, ".");
		const name = esc(t.name);
		if (d.skipped) cases.push(`<testcase classname="${esc(cls)}" name="${name}"><skipped/></testcase>`);
		else if (d.result === "success") cases.push(`<testcase classname="${esc(cls)}" name="${name}"/>`);
		else cases.push(`<testcase classname="${esc(cls)}" name="${name}"><${d.result === "error" ? "error" : "failure"} message="${esc((errors.get(d.testID) ?? d.result).split("\n")[0])}">${esc(errors.get(d.testID) ?? "")}</${d.result === "error" ? "error" : "failure"}></testcase>`);
	}
	return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="flutter" tests="${cases.length}">\n${cases.join("\n")}\n</testsuite>\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) process.stdout.write(flutterToJunit(readFileSync(process.argv[2], "utf8"), process.argv[3] ?? ""));
