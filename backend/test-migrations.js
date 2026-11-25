/**
 * Migration system test suite
 *
 * Validates that backend/migrations.js correctly upgrades databases through
 * every supported version path, that migrations are idempotent, and that a
 * pre-migration backup is always produced.
 *
 * Run with:  node test-migrations.js
 * Exits 0 on success, 1 on failure. Never touches the real db.json -
 * all tests run against copies in a temp directory.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const DatabaseMigrations = require('./migrations');

const TARGET = new DatabaseMigrations({}, '').getTargetVersion();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starwise-migration-test-'));
let failures = 0;

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${label}`);
  } else {
    failures++;
    console.error(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function makeDb(version) {
  const db = {
    starredRepos: [
      { id: 1, full_name: 'a/legacy-repo' }, // no backup field -> needs migration
      { id: 2, full_name: 'b/other-repo' }
    ],
    lists: [{ id: 'list-1', name: 'Tools' }], // missing repoCount
    settings: { aiProvider: 'gemini', aiModel: null },
    unstarHistory: []
  };
  if (version !== undefined) db.dbVersion = version;
  return db;
}

async function runAgainst(db, name) {
  const dbPath = path.join(tmpDir, `${name}.json`);
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2));
  const migrator = new DatabaseMigrations(db, dbPath);
  const didBackup = await migrator.backupDatabase();
  await migrator.runMigrations();
  const saved = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  return { db, saved, migrator, backupPath: didBackup, dbPath };
}

(async () => {
  console.log(`\n🧪 StarWise migration tests (target schema: v${TARGET})\n`);

  // --- Test 1: legacy database (no dbVersion) runs the full chain ---
  console.log('Test 1: legacy database (no version field)');
  {
    const { db, saved, backupPath } = await runAgainst(makeDb(undefined), 'legacy');
    check('migrated to target version', saved.dbVersion === TARGET, `got ${saved.dbVersion}`);
    check('all repos gained backup objects', db.starredRepos.every(r => r.backup && Array.isArray(r.backup.versions)));
    check('lists gained repoCount', db.lists.every(l => l.repoCount !== undefined));
    check('settings preserved', db.settings.aiProvider === 'gemini');
    check('pre-migration backup written', !!backupPath && fs.existsSync(backupPath));
    if (backupPath) {
      const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
      check('backup contains pre-migration data', backup.starredRepos[0].backup === undefined);
      fs.unlinkSync(backupPath); // keep temp dir tidy
    }
  }

  // --- Test 2: intermediate versions upgrade correctly ---
  console.log('\nTest 2: stepwise version paths');
  for (const start of ['1.0.0', '1.1.0', '1.1.9', '1.2.0']) {
    const { saved } = await runAgainst(makeDb(start), `from-${start.replace(/\./g, '_')}`);
    check(`v${start} → v${TARGET}`, saved.dbVersion === TARGET, `got ${saved.dbVersion}`);
  }

  // --- Test 3: already-current database is left alone ---
  console.log('\nTest 3: up-to-date database is a no-op');
  {
    const db = makeDb(TARGET);
    db.starredRepos = [{ id: 1, full_name: 'a/legacy-repo', backup: { status: 'none', versions: [] } }];
    const { migrator, saved } = await runAgainst(db, 'current');
    check('needsMigration() is false', migrator.needsMigration() === false);
    check('dbVersion untouched', saved.dbVersion === TARGET);
  }

  // --- Test 4: database newer than target (e.g. a future 1.4.0) is safe ---
  console.log('\nTest 4: database newer than migration target');
  {
    const db = makeDb('1.4.0');
    const { migrator, saved } = await runAgainst(db, 'newer');
    check('needsMigration() is false for newer db', migrator.needsMigration() === false);
    check('dbVersion NOT downgraded', saved.dbVersion === '1.4.0', `got ${saved.dbVersion}`);
  }

  // --- Test 5: the real db.json migrates cleanly (on a copy - original untouched) ---
  console.log('\nTest 5: real production db.json (migrated on a copy)');
  {
    const realPath = path.join(__dirname, 'db.json');
    if (fs.existsSync(realPath)) {
      const real = JSON.parse(fs.readFileSync(realPath, 'utf8'));
      const originalVersion = real.dbVersion || 'none';
      const repoCount = real.starredRepos.length;
      const listCount = real.lists.length;
      const copy = JSON.parse(JSON.stringify(real));
      const copyPath = path.join(tmpDir, 'real-copy.json');
      fs.writeFileSync(copyPath, JSON.stringify(copy, null, 2));
      const migrator = new DatabaseMigrations(copy, copyPath);
      if (migrator.needsMigration()) {
        await migrator.backupDatabase();
        await migrator.runMigrations();
      }
      check(`real db reaches target (v${originalVersion} → v${copy.dbVersion})`, copy.dbVersion === TARGET, `got ${copy.dbVersion}`);
      check('repo count preserved', copy.starredRepos.length === repoCount, `${copy.starredRepos.length} vs ${repoCount}`);
      check('list count preserved', copy.lists.length === listCount, `${copy.lists.length} vs ${listCount}`);
    } else {
      console.log('  ⏭️  db.json not present, skipped');
    }
  }

  // Cleanup
  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log(`\n${failures === 0 ? '🎉 All tests passed!' : `💥 ${failures} test(s) failed.`}\n`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(error => {
  console.error('\n💥 Test suite crashed:', error);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(1);
});
