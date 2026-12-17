#!/bin/sh
# Container entrypoint: fix up a legacy volume, then drop privileges for good.
#
# Why this exists: the image used to run node as root, so every existing
# deployment has a /data volume owned by root. Flipping the image to a
# non-root user directly would make those installations unable to write
# starwise.db on upgrade - exactly the "upgrade must never lose data" rule.
#
# So the entrypoint starts as root (the image's default user), and:
#   1. checks whether /data is already owned by the app user (uid 1001);
#   2. chowns it only when it is not - a single stat on a healthy boot;
#   3. re-execs the real command as uid/gid 1001 via setpriv.
#
# The node process therefore never runs as root. An interactive shell can be
# opened as the app user with:  docker exec -u starwise <container> sh
set -e

APP_UID=1001
APP_GID=1001

if [ "$(id -u)" = "0" ]; then
  data_uid=$(stat -c %u /data 2>/dev/null || echo "$APP_UID")
  db_uid=$(stat -c %u /data/starwise.db 2>/dev/null || echo "$APP_UID")

  if [ "$data_uid" != "$APP_UID" ] || [ "$db_uid" != "$APP_UID" ]; then
    echo "[entrypoint] migrating /data ownership (uid $data_uid -> $APP_UID)"
    chown -R "$APP_UID:$APP_GID" /data
  fi

  exec setpriv --reuid="$APP_UID" --regid="$APP_GID" --clear-groups "$@"
fi

exec "$@"
