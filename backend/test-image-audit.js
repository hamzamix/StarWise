/**
 * Image audit tests (backend/image-audit.js).
 *
 * Builds a throwaway directory tree that mimics a badly built image (a baked
 * .env, databases, a legacy db.json) plus the files that are always fine, and
 * asserts the auditor finds the former and ignores the latter - including
 * node_modules, whose own junk must not trigger false alarms.
 *
 * Run with:  node test-image-audit.js
 * Exits 0 on success, 1 on failure.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findBakedSecrets, auditImageForBakedSecrets } = require('./image-audit');

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${label}`);
  } else {
    failures++;
    console.error(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'image-audit-'));
const write = (rel, content = 'x') => {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
};

// --- fixtures: a "badly built" image tree ---
write('.env', 'GITHUB_CLIENT_SECRET=leaked');
write('backend/.env', 'SESSION_SECRET=leaked');
write('backend/.env.production', 'OPENROUTER_API_KEY=leaked');
write('backend/db.json', '{"starredRepos":[]}');
write('backend/db.json.backup-pre-sqlite.json', '{}');
write('backend/starwise.db', 'sqlite');
write('backend/starwise.db-wal', 'wal');
// ...and the things a correct build always has
write('backend/index.js', 'console.log(1)');
write('backend/package.json', '{}');
write('backend/node_modules/some-pkg/.env', 'must be ignored');
write('backend/node_modules/some-pkg/data.db', 'must be ignored');
write('public/assets/index.js', 'console.log(2)');
write('README.md', '# hi');

const clean = fs.mkdtempSync(path.join(os.tmpdir(), 'image-audit-clean-'));
fs.mkdirSync(path.join(clean, 'backend'), { recursive: true });
fs.writeFileSync(path.join(clean, 'backend', 'index.js'), 'console.log(1)');
fs.writeFileSync(path.join(clean, 'backend', 'starwise.db'), 'sqlite'); // legit: live data dir
const cleanNoData = fs.mkdtempSync(path.join(os.tmpdir(), 'image-audit-empty-'));

(async () => {
  console.log('🧪 Image audit tests\n');

  console.log('Test 1: finds what must never ship');
  // normalise separators: path.relative hands back backslashes on Windows
  const found = findBakedSecrets([root])
    .map((f) => path.relative(root, f).split(path.sep).join('/'))
    .sort();
  const expected = [
    '.env',
    'backend/.env',
    'backend/.env.production',
    'backend/db.json',
    'backend/db.json.backup-pre-sqlite.json',
    'backend/starwise.db',
    'backend/starwise.db-wal',
  ].sort();
  check('reports every seeded secret/data file',
    JSON.stringify(found) === JSON.stringify(expected),
    `got ${JSON.stringify(found)}`);
  check('ignores node_modules contents',
    !found.some((f) => f.includes('node_modules')), JSON.stringify(found));
  check('ignores ordinary source files',
    !found.some((f) => /index\.js|package\.json|README/.test(f)), JSON.stringify(found));

  console.log('\nTest 2: a clean tree reports nothing');
  check('tree without data files is clean', findBakedSecrets([cleanNoData]).length === 0);
  // The auditor is only ever pointed at /app (code). A starwise.db next to the
  // code is exactly the mistake it exists to catch - live data belongs in /data.
  const nextToCode = findBakedSecrets([path.join(clean, 'backend')])
    .map((f) => path.basename(f));
  check('a database sitting next to the code is flagged',
    JSON.stringify(nextToCode) === JSON.stringify(['starwise.db']), JSON.stringify(nextToCode));

  console.log('\nTest 3: the audit only runs when deployed');
  const captured = [];
  const loud = (line) => captured.push(String(line));
  const devResult = auditImageForBakedSecrets({
    roots: [root], deployed: false, log: loud,
  });
  check('skipped in a source checkout', devResult.length === 0 && captured.length === 0,
    `found=${devResult.length} logged=${captured.length}`);

  const deployedResult = auditImageForBakedSecrets({
    roots: [root], deployed: true, log: loud,
  });
  check('runs when deployed and returns suspects', deployedResult.length === expected.length,
    `got ${deployedResult.length}`);
  check('warning names the offending files',
    captured.some((l) => l.includes('[security]')) &&
    captured.some((l) => l.includes(path.join('backend', '.env'))),
    captured.slice(0, 3).join(' | '));
  check('warning tells the operator what to do',
    captured.some((l) => /scan-image\.sh/.test(l)));

  console.log('\nTest 4: deployed but clean stays quiet');
  const quiet = [];
  const quietResult = auditImageForBakedSecrets({
    roots: [cleanNoData], deployed: true, log: (l) => quiet.push(String(l)),
  });
  check('no suspects, no warning', quietResult.length === 0 && quiet.length === 0);

  console.log('\nTest 5: mounted volumes are not image content');
  // The automatic DB backups write *.db files into /app/backup. That is a
  // volume, not something the build baked in - flagging it made the audit cry
  // wolf on every boot after the first backup (reported against 1.8.2).
  const backupVolume = path.join(root, 'app-backup');
  write('app-backup/_db_backups/db-auto-2026-12-17T00-00-00-000Z.db', 'sqlite');

  const withMount = findBakedSecrets([root], { mounts: [backupVolume] });
  check('backup volume contents are ignored',
    !withMount.some((f) => f.includes(`app-backup`)), JSON.stringify(withMount));
  check('image files are still flagged alongside it',
    withMount.some((f) => path.basename(f) === '.env'), JSON.stringify(withMount));

  const withoutMount = findBakedSecrets([root]);
  check('the same file IS flagged when nothing is mounted',
    withoutMount.some((f) => f.includes(`app-backup`)),
    'a .db outside a volume must never pass silently');

  console.log(`\n${failures === 0 ? '🎉 All tests passed!' : `💥 ${failures} test(s) failed.`}\n`);
  for (const dir of [root, clean, cleanNoData]) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* best effort */ }
  }
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error('\n💥 Image audit test crashed:', error);
  process.exit(1);
});
