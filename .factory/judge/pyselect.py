#!/usr/bin/env python3
"""Pick the Python test files a change can affect, by import graph (design: docs/polytopa-plan.md).

A changed module selects every test file that imports it, directly or through other modules.
Changes that can affect anything (configuration, migrations, dependencies, conftest.py, files
named in "full") select the whole suite. Non-Python areas map to tests through "areas".
Standard library only; reads the repo, changes nothing.

    pyselect.py --repo . --config .factory/judge.json --changed changed.txt [--json]

Config (judge.json, "python_tests"):
    {"testpaths": ["tests"], "full": ["pyproject.toml", "alembic.ini", "migrations/**"],
     "areas": {"console/**": ["tests/test_dashboard*.py"]}, "always": ["tests/test_smoke.py"]}
Prints the selected test files one per line, or ALL.
"""

import argparse
import ast
import fnmatch
import json
import os
import sys
from collections import deque

DEFAULT_FULL = ["pyproject.toml", "setup.py", "setup.cfg", "requirements*.txt", "uv.lock", "poetry.lock",
                "alembic.ini", "migrations/**", "**/conftest.py", "conftest.py", "pytest.ini", "tox.ini",
                "docker-compose*.yml", "docker/**", ".factory/**"]


def glob_match(path, pattern):
    if fnmatch.fnmatch(path, pattern):
        return True
    # "**/" also matches zero directories.
    return pattern.startswith("**/") and fnmatch.fnmatch(path, pattern[3:])


def module_name(rel):
    parts = rel[:-3].split("/")
    if parts[-1] == "__init__":
        parts = parts[:-1]
    return ".".join(parts)


def python_files(repo):
    for root, dirs, files in os.walk(repo):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("node_modules", "__pycache__", "dist", "build", ".venv", "venv")]
        for f in files:
            if f.endswith(".py"):
                yield os.path.relpath(os.path.join(root, f), repo).replace(os.sep, "/")


def imports_of(path, mod, is_pkg):
    """Modules a file imports, as dotted names (relative imports resolved)."""
    try:
        tree = ast.parse(open(path, encoding="utf-8", errors="replace").read(), path)
    except (SyntaxError, ValueError):
        return set()
    out = set()
    pkg = mod if is_pkg else mod.rpartition(".")[0]
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                out.add(a.name)
        elif isinstance(node, ast.ImportFrom):
            base = node.module or ""
            if node.level:
                anchor = pkg.split(".") if pkg else []
                anchor = anchor[: len(anchor) - (node.level - 1)] if node.level > 1 else anchor
                base = ".".join(anchor + ([base] if base else []))
            out.add(base)
            for a in node.names:
                out.add(f"{base}.{a.name}" if base else a.name)
    return out


def build_graph(repo):
    files = list(python_files(repo))
    mods = {module_name(f): f for f in files}
    importers = {f: set() for f in files}
    for f in files:
        mod = module_name(f)
        for name in imports_of(os.path.join(repo, f), mod, f.endswith("__init__.py")):
            # The longest known module that the import names (a.b.c -> a.b.c, else a.b, else a).
            parts = name.split(".")
            for i in range(len(parts), 0, -1):
                target = mods.get(".".join(parts[:i]))
                if target:
                    importers[target].add(f)
                    break
    return files, importers


def is_test(rel, testpaths):
    name = rel.rsplit("/", 1)[-1]
    in_paths = any(rel == p or rel.startswith(p.rstrip("/") + "/") for p in testpaths)
    return in_paths and (name.startswith("test_") or name.endswith("_test.py"))


def select(repo, changed, cfg, graph=None):
    """graph: a (files, importers) pair from build_graph, to reuse across many selections."""
    testpaths = cfg.get("testpaths", ["tests"])
    full = DEFAULT_FULL + cfg.get("full", [])
    reasons = []
    for c in changed:
        hit = next((p for p in full if glob_match(c, p)), None)
        if hit:
            return "ALL", [f"{c} matches {hit}"]
    files, importers = graph or build_graph(repo)
    known = set(files)
    selected = set(t for t in (cfg.get("always") or []) if t in known)
    for c in changed:
        if c.endswith(".py") and c in known:
            seen, queue = {c}, deque([c])
            while queue:
                cur = queue.popleft()
                if is_test(cur, testpaths):
                    selected.add(cur)
                for imp in importers.get(cur, ()):
                    if imp not in seen:
                        seen.add(imp)
                        queue.append(imp)
            reasons.append(f"{c}: {len([s for s in seen if is_test(s, testpaths)])} test file(s) depend on it")
        else:
            for pattern, tests in (cfg.get("areas") or {}).items():
                if glob_match(c, pattern):
                    for t in tests:
                        selected.update(f for f in files if glob_match(f, t) and is_test(f, testpaths))
                    reasons.append(f"{c}: area {pattern}")
    return sorted(selected), reasons


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=".")
    ap.add_argument("--config")
    ap.add_argument("--changed", required=True, help="file with one changed path per line")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    cfg = {}
    if a.config and os.path.exists(a.config):
        cfg = json.load(open(a.config)).get("python_tests", {})
    changed = [l.strip() for l in open(a.changed) if l.strip()]
    result, reasons = select(os.path.abspath(a.repo), changed, cfg)
    if a.json:
        print(json.dumps({"tests": result, "reasons": reasons}))
    elif result == "ALL":
        print("ALL")
    else:
        print("\n".join(result))
    for r in reasons:
        print(r, file=sys.stderr)


if __name__ == "__main__":
    main()
