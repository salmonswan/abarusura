#!/usr/bin/env bash
# Installs the pinned scanners from tools.lock into $TOOLS/bin, refusing any file whose sha256
# does not match. Usage: install-tools.sh <tools.lock> <install dir>
set -euo pipefail
lock=$1; dest=$2
mkdir -p "$dest/bin"; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
while read -r kind name a b c; do
  case "$kind" in
    bin)
      version=$a; url=$b; sha=$c
      if [ -x "$dest/bin/$name" ] && [ -f "$dest/bin/.$name.$version" ]; then continue; fi
      f="$tmp/$(basename "$url")"
      curl -sSfL --retry 3 -o "$f" "$url"
      echo "$sha  $f" | sha256sum -c --quiet - || { echo "checksum mismatch for $name $version" >&2; exit 1; }
      case "$f" in
        *.tar.gz) tar -xzf "$f" -C "$tmp" "$name"; install -m 0755 "$tmp/$name" "$dest/bin/$name" ;;
        *) install -m 0755 "$f" "$dest/bin/$name" ;;
      esac
      touch "$dest/bin/.$name.$version"
      echo "installed $name $version" ;;
    image)
      # Hosts without Docker access (the factory's workers) run these tools another way.
      [ "${TOOLS_SKIP_IMAGES:-}" = 1 ] && continue
      ok=0; for try in 1 2 3; do docker pull -q "$a" >/dev/null && { ok=1; break; }; sleep $((try * 5)); done
      [ $ok = 1 ] || { echo "could not pull $a" >&2; exit 1; }
      echo "pulled $a" ;;
    ''|\#*) ;;
  esac
done < <(grep -v '^\s*#' "$lock")
