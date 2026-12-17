#!/usr/bin/env bash
# Data-loss gate for the Docker upgrade path.
#
# Replays the exact scenario an existing install goes through: a v1.3.0b-era
# JSON database (the format every pre-1.5 deployment ships) is dropped into a
# volume root-owned, the way an old container would have left it, and the image
# under test is booted against it. The run fails unless:
#
#   1. every repo and list in the fixture is imported,
#   2. PRAGMA integrity_check comes back ok,
#   3. a rollback copy of the original JSON is kept next to the database,
#   4. a restart loads from SQLite and does NOT import a second time,
#   5. /data ends up owned by the unprivileged app user (uid 1001).
#
# Any of those failing means an upgrade loses user data - the one bug this
# project must never ship.
#
# Usage: scripts/upgrade-test.sh <fixture.json> [image]
set -euo pipefail

# Git Bash/MSYS rewrites `-v src:dst` arguments into forms the Windows Docker
# CLI rejects (it turns the second colon into a semicolon). Opting out has no
# effect on Linux, so CI is untouched.
export MSYS_NO_PATHCONV=1

FIXTURE="${1:?usage: upgrade-test.sh <fixture.json> [image]}"
IMAGE="${2:-starwise:chain}"
NAME="starwise-upgrade-test"
VOLUME="starwise-upgrade-test-vol"

# Absolute POSIX path first, then hand Windows forms to node and docker when
# running under Git Bash: Windows Node cannot resolve `/c/...`, and the Windows
# Docker CLI rejects a non-absolute host path in `-v` (it reads it as a named
# volume). On Linux cygpath does not exist, so both stay POSIX - which is
# exactly what CI needs.
FIXTURE="$(cd "$(dirname "$FIXTURE")" && pwd)/$(basename "$FIXTURE")"
if command -v cygpath >/dev/null 2>&1; then
  WINDOWS_PATH="$(cygpath -w "$FIXTURE")"
  MOUNT_SOURCE="$WINDOWS_PATH"
  FIXTURE_FOR_NODE="$WINDOWS_PATH"
else
  MOUNT_SOURCE="$FIXTURE"
  FIXTURE_FOR_NODE="$FIXTURE"
fi

fail() { echo "FAILED: $*" >&2; exit 1; }

# --- expectations straight from the fixture (no hardcoded numbers) ----------
EXPECTED_REPOS=$(node -e "console.log(require(process.argv[1]).starredRepos.length)" "$FIXTURE_FOR_NODE")
EXPECTED_LISTS=$(node -e "console.log(require(process.argv[1]).lists.length)" "$FIXTURE_FOR_NODE")
echo "fixture: $EXPECTED_REPOS repos, $EXPECTED_LISTS lists"
echo "image:   $IMAGE"

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker volume rm "$VOLUME" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

# --- seed the volume exactly like an old container would have left it -------
docker volume create "$VOLUME" >/dev/null
docker run --rm \
  -v "$MOUNT_SOURCE:/src/fixture.json:ro" \
  -v "$VOLUME:/dst" \
  alpine sh -c 'cp /src/fixture.json /dst/db.json && chown -R 0:0 /dst'
echo "seeded root-owned db.json"

# --- first boot: legacy import ---------------------------------------------
docker run -d --name "$NAME" \
  -v "$VOLUME:/data" \
  -e GITHUB_CLIENT_ID=ci -e GITHUB_CLIENT_SECRET=ci \
  -e API_KEY=ci -e SESSION_SECRET=ci \
  "$IMAGE" >/dev/null

imported=0
for _ in $(seq 1 60); do
  if docker logs "$NAME" 2>&1 | grep -q "Import complete"; then imported=1; break; fi
  if [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" != "true" ]; then
    docker logs "$NAME" 2>&1 | tail -20
    fail "container exited before the import finished"
  fi
  sleep 2
done
[ "$imported" = "1" ] || { docker logs "$NAME" 2>&1 | tail -20; fail "no legacy import within 120s"; }

LOG=$(docker logs "$NAME" 2>&1)
echo "$LOG" | grep "Import complete" | tail -1
echo "$LOG" | grep -q "Import complete: $EXPECTED_REPOS repos, $EXPECTED_LISTS lists" \
  || fail "import did not carry every repo/list over"

# --- rollback copy of the original JSON must survive ------------------------
docker run --rm -v "$VOLUME:/v" alpine sh -c 'ls /v/db.json.backup-pre-sqlite-* >/dev/null 2>&1' \
  || fail "no rollback copy of the legacy db.json"

# --- the database itself ----------------------------------------------------
query() {
  docker exec "$NAME" node -e '
    const D = require("/app/backend/node_modules/better-sqlite3");
    const db = new D("/data/starwise.db", { readonly: true });
    const repos = db.prepare("SELECT COUNT(*) c FROM repos").get().c;
    const lists = db.prepare("SELECT COUNT(*) c FROM lists").get().c;
    const integrity = db.prepare("PRAGMA integrity_check").get().integrity_check;
    console.log(repos + " " + lists + " " + integrity);
    db.close();'
}
read -r REPOS LISTS INTEGRITY <<<"$(query)"
echo "database: repos=$REPOS lists=$LISTS integrity=$INTEGRITY"
[ "$REPOS" = "$EXPECTED_REPOS" ] || fail "expected $EXPECTED_REPOS repos in SQLite, found $REPOS"
[ "$LISTS" = "$EXPECTED_LISTS" ] || fail "expected $EXPECTED_LISTS lists in SQLite, found $LISTS"
[ "$INTEGRITY" = "ok" ] || fail "integrity_check said: $INTEGRITY"

# --- restart: load from SQLite, never import again --------------------------
IMPORTS_BEFORE=$(docker logs "$NAME" 2>&1 | grep -c "Import complete" || true)
docker restart "$NAME" >/dev/null

loaded=0
for _ in $(seq 1 30); do
  if docker logs "$NAME" 2>&1 | grep -q "Database loaded from /data/starwise.db. Found $EXPECTED_REPOS repos"; then
    loaded=1; break
  fi
  sleep 2
done
[ "$loaded" = "1" ] || { docker logs "$NAME" 2>&1 | tail -20; fail "restart did not load the database"; }

IMPORTS_AFTER=$(docker logs "$NAME" 2>&1 | grep -c "Import complete" || true)
[ "$IMPORTS_AFTER" = "$IMPORTS_BEFORE" ] \
  || fail "database was imported a second time on restart ($IMPORTS_BEFORE -> $IMPORTS_AFTER)"

read -r REPOS2 LISTS2 INTEGRITY2 <<<"$(query)"
[ "$REPOS2" = "$EXPECTED_REPOS" ] && [ "$LISTS2" = "$EXPECTED_LISTS" ] && [ "$INTEGRITY2" = "ok" ] \
  || fail "data changed across a restart: repos=$REPOS2 lists=$LISTS2 integrity=$INTEGRITY2"

# --- the volume must belong to the app user, not root -----------------------
OWNER=$(docker run --rm -v "$VOLUME:/v" alpine sh -c 'stat -c %u /v/starwise.db')
[ "$OWNER" = "1001" ] || fail "/data/starwise.db is owned by uid $OWNER, expected 1001"

echo "PASSED: $EXPECTED_REPOS repos and $EXPECTED_LISTS lists survived import, restart and integrity checks."
