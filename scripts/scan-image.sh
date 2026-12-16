#!/usr/bin/env bash
# Secret/data leak gate for StarWise images.
#
# Fails (exit 1) when the image contains anything that must never ship:
#   .env files or legacy db.json backups anywhere (secrets),
#   SQLite databases, logs or *.out files inside /app or /data (our code/data).
# This is the exact class of bug that leaked live credentials in the
# pre-1.8.0 public images.
#
# Distro files (/var/log/apt, npm's own debug logs) are deliberately out of
# scope - they are not ours to ship, but they are not secrets either.
#
# Two passes:
#   1. runtime filesystem - what a container can actually read at boot
#   2. every image blob   - catches files baked into an earlier layer and
#      deleted later (still extractable by anyone who pulls the image)
#
# Usage: scripts/scan-image.sh [image]     (default hamzamix/starwise:latest)
set -euo pipefail

IMG="${1:-hamzamix/starwise:latest}"

# Secrets: fail anywhere in the image.
FORBIDDEN_ANY='(^|/)(\.env|\.env\..*|db\.json|db\.json\..*)$'
# Our data/logs: fail only under app/ or data/ (layer paths have no leading /).
FORBIDDEN_APP='(^|/)(app|data)/.*(\.db|\.db-wal|\.db-shm|\.log|\.out)$'

echo "Scanning image: $IMG"

# --- Pass 1: runtime filesystem -------------------------------------------
echo "[1/2] runtime filesystem"
runtime_hits=$(docker run --rm --entrypoint sh "$IMG" -c '
  find / -xdev \( -path /proc -o -path /sys -o -path /dev \) -prune -o \
    -type f \( -name ".env" -o -name ".env.*" -o -name "db.json" \
               -o -name "db.json.*" \) \
    -not -path "*/node_modules/*" -print 2>/dev/null
  for d in /app /data; do
    [ -d "$d" ] || continue
    find "$d" -type f \( -name "*.db" -o -name "*.db-wal" -o -name "*.db-shm" \
                         -o -name "*.log" -o -name "*.out" \) \
      -not -path "*/node_modules/*" -print 2>/dev/null
  done' || true)

if [ -n "$runtime_hits" ]; then
  echo "FAILED: forbidden files readable inside the container:"
  echo "$runtime_hits"
  exit 1
fi
echo "  ok - no secrets, databases or logs at runtime"

# --- Pass 2: every image blob ----------------------------------------------
echo "[2/2] image blobs (docker save)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
docker save "$IMG" -o "$tmp/img.tar"
tar -xf "$tmp/img.tar" -C "$tmp"

layer_hits=""
while IFS= read -r blob; do
  # blobs are either layer tars or small config JSON - only tars list cleanly
  entries=$(tar -tf "$blob" 2>/dev/null | grep -v 'node_modules/' || true)
  if [ -n "$entries" ]; then
    # two independent rules: secrets anywhere, data/logs only under app|data
    bad_any=$(printf '%s\n' "$entries" | grep -E "$FORBIDDEN_ANY" || true)
    bad_app=$(printf '%s\n' "$entries" | grep -E "$FORBIDDEN_APP" || true)
    bad=$(printf '%s\n%s\n' "$bad_any" "$bad_app" | sed '/^$/d' | sort -u)
    if [ -n "$bad" ]; then
      layer_hits="${layer_hits}${bad}
"
    fi
  fi
done < <(find "$tmp" -type f ! -name 'img.tar' ! -name 'manifest.json' ! -name 'index.json')

if [ -n "$layer_hits" ]; then
  echo "FAILED: forbidden paths baked into image layers:"
  printf '%s' "$layer_hits" | sort -u
  exit 1
fi

echo "  ok - every layer is clean"
echo "PASSED: $IMG ships no secrets, databases or logs."
