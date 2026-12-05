#!/usr/bin/env bash
# Runs the scanners on a checkout without running any of its code. Scanner configuration comes
# from the trusted judge folder; config and ignore files inside the checkout are not honoured.
# Usage: scan.sh <checkout> <out dir> <trusted .factory dir> [base ref]
# Env: TOOLS (scanner install dir), FACTORY_SCRUB=1 (CI: delete PR scanner configs in the checkout)
set -uo pipefail
repo=$(cd "$1" && pwd); out=$(mkdir -p "$2" && cd "$2" && pwd); trusted=$(cd "$3" && pwd); base=${4:-}
judge="$trusted/judge"; cfg="$trusted/judge.json"
export PATH="${TOOLS:-$HOME/.cache/factory-tools}/bin:$PATH"
# One shared vulnerability database (about 2 GB), not one per job; the janitor ages it out.
export TRIVY_CACHE_DIR="${TRIVY_CACHE_DIR:-${TOOLS:-$HOME/.cache/factory-tools}/trivy-cache}"
semgrep_image=$(awk '$1=="image" && $2=="semgrep" {print $3}' "$judge/tools.lock")
cd "$repo"

if [ "${FACTORY_SCRUB:-}" = 1 ]; then
  rm -f .gitleaks.toml .gitleaksignore .semgrepignore .trivyignore trivy.yaml osv-scanner.toml
fi

# Secrets: every commit the PR adds, plus the files as they are now.
if [ -n "$base" ]; then
  gitleaks git --log-opts="$base..HEAD" --config "$judge/gitleaks.toml" --gitleaks-ignore-path "$judge" \
    --report-format json --report-path "$out/gitleaks.json" --redact --no-banner --exit-code 0 . || rm -f "$out/gitleaks.json"
else
  gitleaks dir --config "$judge/gitleaks.toml" --gitleaks-ignore-path "$judge" \
    --report-format json --report-path "$out/gitleaks.json" --redact --no-banner --exit-code 0 . || rm -f "$out/gitleaks.json"
fi

# Dependencies and licences (licence data from deps.dev; no install needed).
allow=$(node -e 'import("'"$judge"'/lib/licences.mjs").then(m=>console.log(m.osvAllowlist()))')
# Time-limited: its licence lookups go over the network and a stalled connection never times out
# by itself (seen 2026-12-04: a job waited 37 minutes). A timeout is retried once.
osv() {
  timeout -k 30 600 osv-scanner scan source -r --config "$judge/osv-scanner.toml" --licenses="$allow" --format json \
    --output-file "$out/osv.json" . > "$out/osv.log" 2>&1
}
osv; code=$?
if [ $code -ge 124 ]; then echo "osv-scanner timed out; trying once more"; osv; code=$?; fi
[ $code -le 1 ] || { echo "osv-scanner failed ($code)"; rm -f "$out/osv.json"; }

# Static analysis with the pinned semgrep: the image in CI, or the same version installed
# locally (FACTORY_SEMGREP=local) where the image cannot be pulled. Ignore list from the trusted judge.
excludes=$(grep -v -e '^#' -e '^$' "$judge/semgrepignore" | sed 's/^/--exclude=/' | tr '\n' ' ')
semgrep_args="scan --config p/default --metrics off --quiet $excludes --json"
if [ "${FACTORY_SEMGREP:-}" = local ] && command -v semgrep > /dev/null; then
  want=$(echo "$semgrep_image" | sed -E 's/.*:([0-9.]+)@.*/\1/')
  have=$(semgrep --version 2>/dev/null)
  [ "$want" = "$have" ] || echo "warning: local semgrep $have differs from the pinned $want"
  SEMGREP_SEND_METRICS=off semgrep $semgrep_args --output "$out/semgrep.json" . > "$out/semgrep.log" 2>&1 || true
else
  docker run --rm --user "$(id -u):$(id -g)" -v "$repo:/src:ro" -v "$out:/out" -w /src \
    -e HOME=/tmp -e SEMGREP_SEND_METRICS=off "$semgrep_image" semgrep $semgrep_args --output /out/semgrep.json \
    > "$out/semgrep.log" 2>&1 || true
fi
[ -s "$out/semgrep.json" ] || { echo "semgrep produced no report"; rm -f "$out/semgrep.json"; }

# Containers and infrastructure: config files in the repo, and the images the repo runs.
trivy config --quiet --format json --output "$out/trivy-config.json" . > "$out/trivy.log" 2>&1 || rm -f "$out/trivy-config.json"
# Images: the trusted list, plus every image the checkout's compose files name (data, not code),
# so a PR that changes an image is judged on the image it actually uses.
: > "$out/images.txt"
{
  node -e 'const c=require("'"$cfg"'");for(const i of c.images??[])console.log(i)' 2>/dev/null
  for f in $(node -e 'const c=require("'"$cfg"'");for(const f of c.compose_files??[])console.log(f)' 2>/dev/null); do
    [ -f "$f" ] && sed -nE 's/^[[:space:]]*image:[[:space:]]*["'"'"']?([^"'"'"'[:space:]]+).*/\1/p' "$f"
  done
} | grep -E '^[a-z0-9][a-z0-9._/-]*(:[A-Za-z0-9._-]+)?(@sha256:[a-f0-9]{64})?$' | sort -u > "$out/images.txt"
i=0
while read -r img; do
  i=$((i+1))
  trivy image --quiet --scanners vuln --ignore-unfixed --format json --output "$out/trivy-image-$i.json" "$img" >> "$out/trivy.log" 2>&1 || rm -f "$out/trivy-image-$i.json"
done < "$out/images.txt"

# SBOM (never blocks).
syft "dir:." -q --exclude './**/node_modules/**' -o "cyclonedx-json=$out/sbom.cdx.json" || true
ls -1 "$out"
