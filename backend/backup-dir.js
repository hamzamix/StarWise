/**
 * Picks a writable directory for backups.
 *
 * The legacy location is `../backup` relative to the backend (i.e. `/app/backup`
 * in a container, `./backup` in a checkout). Compose mounts it as a volume so
 * backup zips land on the host, and existing installations depend on that path.
 *
 * But with a read-only root filesystem and *no* backup mount, creating that
 * directory fails with EROFS and the app cannot even boot - reported from
 * testing the published 1.8.2 image. So the legacy path is only used when it
 * is actually writable; otherwise we fall back to `<data dir>/backup`, which is
 * always a volume in Docker (/data) and therefore always writable.
 *
 * `BACKUP_DIR` overrides everything when set.
 */
const fs = require('fs');
const path = require('path');

/** True when the directory exists (or can be created) and is writable. */
function isWritable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch (error) {
    return false;
  }
}

function resolveBackupDir(legacyDir, dataDir, env = process.env) {
  if (env.BACKUP_DIR) {
    fs.mkdirSync(env.BACKUP_DIR, { recursive: true });
    return env.BACKUP_DIR;
  }
  if (isWritable(legacyDir)) return legacyDir;

  const fallback = path.join(dataDir, 'backup');
  // /data is the volume: if this fails there is nothing to fall back to.
  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

module.exports = { resolveBackupDir, isWritable };
