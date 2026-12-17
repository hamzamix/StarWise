#!/bin/sh
# Container entrypoint: fix up legacy volumes, then drop privileges for good.
#
# Why this exists: the image used to run node as root, so every existing
# deployment has /data (and possibly /app/backup) owned by root. Flipping the
# image to a non-root user directly would make those installations unable to
# write starwise.db on upgrade - exactly the "an upgrade must never lose data"
# rule.
#
# So the entrypoint starts as root (the image's default user) and:
#   1. checks whether each writable directory already belongs to the app user;
#   2. chowns it only when it does not - two stats on a healthy boot;
#   3. re-execs the real command as uid/gid 1001 via setpriv.
#
# The node process therefore never runs as root. An interactive shell can be
# opened as the app user with:  docker exec -u starwise <container> sh
set -e

APP_UID=1001
APP_GID=1001

# $1 = directory to own, $2 = optional file that must also be owned
needs_chown() {
  dir="$1"
  probe="$2"
  [ -d "$dir" ] || return 1
  if [ "$(stat -c %u "$dir" 2>/dev/null || echo "$APP_UID")" != "$APP_UID" ]; then
    return 0
  fi
  if [ -n "$probe" ] && [ -e "$probe" ]; then
    if [ "$(stat -c %u "$probe" 2>/dev/null || echo "$APP_UID")" != "$APP_UID" ]; then
      return 0
    fi
  fi
  return 1
}

if [ "$(id -u)" = "0" ]; then
  if needs_chown /data /data/starwise.db; then
    echo "[entrypoint] migrating /data ownership to uid $APP_UID"
    chown -R "$APP_UID:$APP_GID" /data
  fi
  # Backup zips live here; it is a mounted volume in compose, so it starts out
  # root-owned exactly like /data does.
  if needs_chown /app/backup ""; then
    echo "[entrypoint] migrating /app/backup ownership to uid $APP_UID"
    chown -R "$APP_UID:$APP_GID" /app/backup
  fi

  exec setpriv --reuid="$APP_UID" --regid="$APP_GID" --clear-groups "$@"
fi

exec "$@"
