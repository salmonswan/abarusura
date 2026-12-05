#!/usr/bin/env node
// Runs the project's own commands (install, setup, build, lint, tests) from the TRUSTED judge
// config, recording each exit code and log. Runs PR code, so it must run without secrets or
// write tokens. Never stops at the first failure: the verdict needs every result.
//
//   node run.mjs --config <trusted judge.json> --repo <checkout> [--out results]

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { config: { type: "string" }, repo: { type: "string", default: "." }, out: { type: "string", default: "results" }, only: { type: "string" }, base: { type: "string" } } });
const repo = resolve(values.repo);
const cfg = JSON.parse(readFileSync(values.config, "utf8"));
const out = resolve(repo, values.out);
mkdirSync(join(out, "exec"), { recursive: true });
const appDir = join(repo, cfg.app_dir ?? ".");
const only = values.only ? values.only.split(",") : undefined;

// What the change touches, for commands that choose their tests (judge/pyselect.py).
// An empty file means the change touches nothing; no file means unknown (the full suite runs).
const changedFile = join(out, "changed.txt");
let changedKnown = false;
if (values.base) {
	const d = spawnSync("git", ["-C", repo, "diff", "--name-only", `${values.base}...HEAD`], { encoding: "utf8" });
	if (d.status === 0) {
		writeFileSync(changedFile, d.stdout);
		changedKnown = true;
	} else console.log(`changed files unknown (git diff ${values.base}...HEAD failed): commands that choose their tests run all of them`);
}

// install and setup: a command string, or a list of steps ({ key, run, dir, env }).
const asSteps = (v, prefix) => (Array.isArray(v) ? v : v ? [v] : []).map((s, i) => (typeof s === "string" ? { key: `${prefix}${i ? `-${i + 1}` : ""}`, run: s, timeoutMinutes: 15 } : { timeoutMinutes: 15, ...s, key: s.key ?? `${prefix}-${i + 1}` }));
const steps = [...asSteps(cfg.install, "install"), ...asSteps(cfg.setup, "setup").map((s, i) => (typeof (cfg.setup ?? [])[i] === "string" ? { ...s, key: `setup-${i + 1}` } : s))];
for (const c of cfg.commands ?? []) steps.push(c);
const judgeDir = dirname(new URL(import.meta.url).pathname);

let failed = 0;
for (const s of steps) {
	if (only && !only.includes(s.key)) continue;
	const started = Date.now();
	console.log(`::group::${s.key}: ${s.run}`);
	const r = spawnSync("bash", ["-o", "pipefail", "-c", s.run], {
		cwd: s.dir ? join(repo, s.dir) : appDir,
		env: { ...process.env, CI: process.env.CI ?? "true", FORCE_COLOR: "0", ...(cfg.env ?? {}), ...(s.env ?? {}), FACTORY_REPO: repo, FACTORY_RESULTS: out, FACTORY_JUDGE_DIR: judgeDir, FACTORY_CHANGED_FILE: changedKnown ? changedFile : "" },
		encoding: "utf8",
		maxBuffer: 512 * 1024 * 1024,
		timeout: (s.timeoutMinutes ?? 30) * Number(process.env.FACTORY_TIMEOUT_FACTOR ?? 1) * 60 * 1000,
	});
	const code = r.error ? 124 : (r.status ?? 1);
	const log = `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `\n[runner] ${r.error.message}\n` : ""}`;
	writeFileSync(join(out, "exec", `${s.key}.log`), log);
	writeFileSync(join(out, "exec", `${s.key}.exit`), `${code}\n`);
	writeFileSync(join(out, "exec", `${s.key}.secs`), `${Math.round((Date.now() - started) / 1000)}\n`);
	process.stdout.write(log.split("\n").slice(-80).join("\n"));
	console.log(`\n::endgroup::\n${s.key}: exit ${code} in ${Math.round((Date.now() - started) / 1000)} s`);
	if (code !== 0) failed++;
}
console.log(`${failed} step(s) failed. The verdict job decides; this job always succeeds.`);
