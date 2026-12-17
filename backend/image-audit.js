/**
 * Boot-time audit of the files an image was built with.
 *
 * Defence in depth for the incident that started all this: the pre-1.8.0
 * images shipped a real `.env` (and, in older ones, a real db.json) inside
 * their layers. CI now blocks that with scripts/scan-image.sh, but an image
 * can also be built by hand and pushed from a laptop - so the app checks its
 * own filesystem at startup and screams if it finds one.
 *
 * Mounted volumes are deliberately skipped: a backup volume legitimately holds
 * *.db files (the automatic DB backups), and flagging those would cry wolf on
 * every boot after the first backup - reported from testing 1.8.2.
 *
 * It only runs in a deployed image. A source checkout legitimately has
 * backend/db.json and backend/starwise.db next to the code, so auditing there
 * would produce nothing but false alarms.
 */
const fs = require('fs');
const path = require('path');

// Anything that looks like a secret or a database.
const FORBIDDEN = /^\.env(\..*)?$|^db\.json(\..*)?$|\.db(-wal|-shm)?$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'public', 'dist']);

/**
 * Absolute paths that are mount points (volumes, tmpfs, bind mounts).
 * `options.mounts` lets tests inject them; on a non-Linux host the list is
 * empty, which is exactly right - there are no container volumes there.
 */
function mountPoints(options = {}) {
  if (Array.isArray(options.mounts)) return new Set(options.mounts);
  try {
    return new Set(
      fs.readFileSync('/proc/self/mounts', 'utf8')
        .split('\n')
        .map((line) => line.split(/\s+/)[1])
        .filter(Boolean)
    );
  } catch (error) {
    return new Set();
  }
}

/** Recursively list forbidden files under `roots`. Exported for tests. */
function findBakedSecrets(roots, options = {}) {
  const maxDepth = options.maxDepth || 4;
  const mounts = mountPoints(options);
  const found = [];

  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    if (mounts.has(dir)) return; // a volume, not image content
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      return; // unreadable / missing - not our problem here
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (mounts.has(full)) continue; // e.g. a bind-mounted file
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
      } else if (FORBIDDEN.test(entry.name)) {
        found.push(full);
      }
    }
  };

  for (const root of roots) {
    if (fs.existsSync(root)) walk(root, 0);
  }
  return found;
}

/**
 * Run the audit and log a loud warning when something is found.
 * Returns the list (empty when clean) so callers/tests can assert on it.
 */
function auditImageForBakedSecrets(options = {}) {
  const roots = options.roots || ['/app'];
  const deployed = options.deployed !== undefined
    ? options.deployed
    : (process.env.NODE_ENV === 'production' || !!process.env.USE_DATA_DIR);
  const log = options.log || console.error;

  if (!deployed) return [];

  const suspects = findBakedSecrets(roots, options);
  if (suspects.length === 0) return suspects;

  log('');
  log('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
  log('[security] Files that must never ship were found in this image:');
  for (const file of suspects) log(`[security]     - ${file}`);
  log('[security] This build baked in a .env or the database. Do NOT publish');
  log('[security] or deploy it: rebuild from a clean checkout and run');
  log('[security] scripts/scan-image.sh first.');
  log('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
  return suspects;
}

module.exports = { findBakedSecrets, auditImageForBakedSecrets, mountPoints, FORBIDDEN };
