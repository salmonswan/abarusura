#!/usr/bin/env bash
# Runs `flutter test` in the current Flutter package and writes a JUnit report for the judge.
#   flutter-test.sh JUNIT_PATH [flutter test arguments]
set -uo pipefail
junit="$1"; shift
report="$(mktemp)"
flutter test --file-reporter="json:$report" "$@"
code=$?
node "$FACTORY_JUDGE_DIR/lib/flutter-junit.mjs" "$report" "$PWD" > "$junit"
rm -f "$report"
exit $code
