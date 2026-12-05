#!/usr/bin/env bash
# Runs the pytest files a change can affect (judge/pyselect.py), or the whole suite when the
# selection says ALL or no change list is given. Extra arguments go to pytest.
#   pytest-selected.sh --junitxml=results/junit-py.xml -n 8
set -uo pipefail
cfg="${FACTORY_JUDGE_CONFIG:-.factory/judge.json}"
# A change list that exists but is empty: the change touches no file (nothing to test). No list at
# all: the changes are unknown, so the whole suite runs.
if [ -n "${FACTORY_CHANGED_FILE:-}" ] && [ -f "$FACTORY_CHANGED_FILE" ]; then
  if [ -s "$FACTORY_CHANGED_FILE" ]; then
    sel=$(python3 "$FACTORY_JUDGE_DIR/pyselect.py" --repo . --config "$cfg" --changed "$FACTORY_CHANGED_FILE")
  else
    sel=""
  fi
else
  sel=ALL
fi
if [ "$sel" = "ALL" ]; then
  echo "test selection: the full suite"
  exec pytest "$@"
elif [ -z "$sel" ]; then
  echo "test selection: no Python tests are affected by this change"
  junit=$(printf '%s\n' "$@" | sed -n 's/^--junitxml=//p' | head -1)
  [ -n "$junit" ] && printf '<testsuite tests="0"></testsuite>\n' > "$junit"
  exit 0
else
  echo "test selection: $(echo "$sel" | wc -l) file(s)"
  # shellcheck disable=SC2086
  exec pytest "$@" $sel
fi
