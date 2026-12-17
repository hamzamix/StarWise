/**
 * Backup directory resolution tests (backend/backup-dir.js).
 *
 * The regression this guards: with a read-only root filesystem and no backup
 * mount, the legacy /app/backup cannot be created, and the app used to die on
 * `mkdir` before it ever listened. The resolver must fall back to the data
 * directory instead - and must keep using the legacy path when it works, so
 * existing compose mounts (./backup:/app/backup) behave exactly as before.
 *
 * Run with:  node test-backup-dir.js
 * Exits 0 on success, 1 on failure.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveBackupDir, isWritable } = require('./backup-dir');

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${label}`);
  } else {
    failures++;
    console.error(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-dir-'));

(async () => {
  console.log('🧪 Backup directory tests\n');

  console.log('Test 1: legacy path wins when it is writable (compose mount case)');
  const legacy = path.join(root, 'app-backup');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const resolved1 = resolveBackupDir(legacy, dataDir, {});
  check('legacy directory used', resolved1 === legacy, resolved1);
  check('legacy directory now exists', fs.existsSync(legacy));

  console.log('\nTest 2: falls back when the legacy path cannot be created (read-only)');
  // A file where a directory is expected makes mkdir fail the same way EROFS
  // does, and works on any OS the tests run on.
  const blocked = path.join(root, 'blocked');
  fs.writeFileSync(blocked, 'not a directory');
  const legacyImpossible = path.join(blocked, 'backup');
  const resolved2 = resolveBackupDir(legacyImpossible, dataDir, {});
  check('falls back to <data dir>/backup', resolved2 === path.join(dataDir, 'backup'), resolved2);
  check('fallback directory created', fs.existsSync(resolved2));

  console.log('\nTest 3: BACKUP_DIR overrides everything');
  const override = path.join(root, 'elsewhere');
  const resolved3 = resolveBackupDir(legacyImpossible, dataDir, { BACKUP_DIR: override });
  check('override wins', resolved3 === override, resolved3);
  check('override directory created', fs.existsSync(override));

  console.log('\nTest 4: isWritable reports honestly');
  check('writable dir -> true', isWritable(dataDir) === true);
  check('file-as-dir -> false', isWritable(blocked) === false);

  console.log(`\n${failures === 0 ? '🎉 All tests passed!' : `💥 ${failures} test(s) failed.`}\n`);
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (e) { /* best effort */ }
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error('\n💥 Backup directory test crashed:', error);
  process.exit(1);
});
