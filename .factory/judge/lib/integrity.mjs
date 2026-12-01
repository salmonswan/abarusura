// Integrity checks on the diff between the base branch and the PR head (design section 8, rule 3):
// agents must not weaken tests, and changes to the files that decide how a PR is judged need gate 4.

import { execFileSync } from "node:child_process";

export function globToRegExp(glob) {
	let re = "";
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		if (c === "*") {
			if (glob[i + 1] === "*") {
				const slash = glob[i + 2] === "/";
				re += slash ? "(?:.*/)?" : ".*";
				i += slash ? 2 : 1;
			} else re += "[^/]*";
		} else if (c === "?") re += "[^/]";
		else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`^${re}$`);
}
export const matches = (path, globs) => globs.some((g) => globToRegExp(g).test(path));

const git = (repo, args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

/** Files changed between base and head: [{ status: "A"|"M"|"D"|"R", path, oldPath? }] */
export function changedFiles(repo, base, head) {
	const out = git(repo, ["diff", "--name-status", "-M", `${base}...${head}`]);
	return out
		.split("\n")
		.filter(Boolean)
		.map((l) => {
			const [st, a, b] = l.split("\t");
			const status = st[0];
			return status === "R" ? { status, path: b, oldPath: a } : { status, path: a };
		});
}

export function fileDiff(repo, base, head, path) {
	return git(repo, ["diff", "-U0", `${base}...${head}`, "--", path]);
}

const SKIP_PATTERNS = [
	{ re: /\b(?:it|test|describe|context|suite)\.only\s*\(/, what: "`.only` focuses the run on some tests and silently skips the rest" },
	{ re: /\b(?:it|test|describe|context|suite)\.(?:skip|todo|fixme)\s*\(/, what: "a test is skipped" },
	{ re: /\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(/, what: "a test is skipped or focused" },
	{ re: /@pytest\.mark\.(?:skip|skipif|xfail)\b|pytest\.skip\s*\(|\bunittest\.skip\b/, what: "a Python test is skipped or marked as expected to fail" },
	{ re: /\bt\.Skip\s*\(/, what: "a Go test is skipped" },
];
const ASSERTION = /\b(?:expect|assert\w*|should|toBe|toEqual|toHaveBeenCalled\w*)\b|\bassert\s/;
const SNAPSHOT = /(^|\/)__snapshots__\/|\.snap$|-snapshots\//;

/**
 * Test integrity findings. Each finding: { kind, path, line?, message }.
 * Blocking unless the PR carries the label `tests-changed-ok` (a person's decision).
 */
export function testIntegrity(repo, base, head, testGlobs) {
	const findings = [];
	for (const f of changedFiles(repo, base, head)) {
		const isTest = matches(f.path, testGlobs) || (f.oldPath && matches(f.oldPath, testGlobs));
		if (SNAPSHOT.test(f.path)) {
			if (f.status !== "A") findings.push({ kind: "snapshot", path: f.path, message: "a stored snapshot was changed or deleted" });
			continue;
		}
		if (!isTest) continue;
		if (f.status === "D") {
			findings.push({ kind: "deleted-test", path: f.path, message: "a test file was deleted" });
			continue;
		}
		if (f.status === "A") {
			// New test files may not use .only (it would skip the rest of the suite).
			const added = fileDiff(repo, base, head, f.path);
			for (const l of added.split("\n").filter((x) => x.startsWith("+") && !x.startsWith("+++"))) {
				if (/\.only\s*\(|\bfit\s*\(|\bfdescribe\s*\(/.test(l)) findings.push({ kind: "skip", path: f.path, message: "`.only` focuses the run on some tests and silently skips the rest" });
			}
			continue;
		}
		const diff = fileDiff(repo, base, head, f.path);
		let line = 0;
		let removedAssertions = 0;
		let addedAssertions = 0;
		for (const l of diff.split("\n")) {
			const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(l);
			if (hunk) {
				line = Number(hunk[1]);
				continue;
			}
			if (l.startsWith("+") && !l.startsWith("+++")) {
				for (const p of SKIP_PATTERNS) if (p.re.test(l)) findings.push({ kind: "skip", path: f.path, line, message: p.what });
				if (ASSERTION.test(l)) addedAssertions++;
				line++;
			} else if (l.startsWith("-") && !l.startsWith("---")) {
				if (ASSERTION.test(l)) removedAssertions++;
			}
		}
		if (removedAssertions > addedAssertions) {
			findings.push({ kind: "fewer-assertions", path: f.path, message: `${removedAssertions - addedAssertions} fewer assertion line(s) than before` });
		}
	}
	return findings;
}

/** Changed files that decide how a PR is judged, or run code outside the guard. */
export function protectedChanges(repo, base, head, protectedGlobs) {
	return changedFiles(repo, base, head)
		.filter((f) => matches(f.path, protectedGlobs) || (f.oldPath && matches(f.oldPath, protectedGlobs)))
		.map((f) => ({ kind: "protected", path: f.path, message: `${f.status === "D" ? "deleted" : f.status === "A" ? "added" : "changed"}; needs a second named approval (gate 4)` }));
}
