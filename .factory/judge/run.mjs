#!/usr/bin/env node
// Runs the project's own commands (install, setup, build, lint, tests) from the TRUSTED judge
// config, recording each exit code and log. Runs PR code, so it must run without secrets or
// write tokens. Never stops at the first failure: the verdict needs every result.
//
//   node run.mjs --config <trusted judge.json> --repo <checkout> [--out results]

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { config: { type: "string" }, repo: { type: "string", default: "." }, out: { type: "string", default: "results" }, only: { type: "string" } } });
const repo = resolve(values.repo);
const cfg = JSON.parse(readFileSync(values.config, "utf8"));
const out = resolve(repo, values.out);
mkdirSync(join(out, "exec"), { recursive: true });
const appDir = join(repo, cfg.app_dir ?? ".");
const only = values.only ? values.only.split(",") : undefined;

const steps = [];
if (cfg.install) steps.push({ key: "install", run: cfg.install, timeoutMinutes: 15 });
for (const [i, s] of (cfg.setup ?? []).entries()) steps.push({ key: `setup-${i + 1}`, run: s, timeoutMinutes: 15 });
for (const c of cfg.commands ?? []) steps.push(c);

let failed = 0;
for (const s of steps) {
	if (only && !only.includes(s.key)) continue;
	const started = Date.now();
	console.log(`::group::${s.key}: ${s.run}`);
	const r = spawnSync("bash", ["-o", "pipefail", "-c", s.run], {
		cwd: appDir,
		env: { ...process.env, CI: process.env.CI ?? "true", FORCE_COLOR: "0" },
		encoding: "utf8",
		maxBuffer: 512 * 1024 * 1024,
		timeout: (s.timeoutMinutes ?? 30) * 60 * 1000,
	});
	const code = r.error ? 124 : (r.status ?? 1);
	const log = `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? `\n[runner] ${r.error.message}\n` : ""}`;
	writeFileSync(join(out, "exec", `${s.key}.log`), log);
	writeFileSync(join(out, "exec", `${s.key}.exit`), `${code}\n`);
	process.stdout.write(log.split("\n").slice(-80).join("\n"));
	console.log(`\n::endgroup::\n${s.key}: exit ${code} in ${Math.round((Date.now() - started) / 1000)} s`);
	if (code !== 0) failed++;
}
console.log(`${failed} step(s) failed. The verdict job decides; this job always succeeds.`);
