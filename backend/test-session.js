/**
 * Persistent session store tests (backend/session-store.js).
 *
 * The entire point of the store is that a session survives a restart, so the
 * central assertion is: write a session, close the store, open a fresh
 * instance on the same file (exactly what a container restart does), read it
 * back. Everything else covers expiry and cleanup.
 *
 * Run with:  node test-session.js
 * Exits 0 on success, 1 on failure.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SqliteSessionStore } = require('./session-store');

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${label}`);
  } else {
    failures++;
    console.error(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const file = path.join(os.tmpdir(), `starwise-sessions-${process.pid}-${Date.now()}.db`);

function makeSession(ttlMs, user = 'session-test') {
  return {
    cookie: {
      originalMaxAge: ttlMs,
      expires: new Date(Date.now() + ttlMs),
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
    },
    passport: { user: { displayName: user } },
  };
}

const get = (s, sid) => new Promise((resolve, reject) => s.get(sid, (e, v) => (e ? reject(e) : resolve(v))));
const set = (s, sid, v) => new Promise((resolve, reject) => s.set(sid, v, (e) => (e ? reject(e) : resolve())));
const destroy = (s, sid) => new Promise((resolve, reject) => s.destroy(sid, (e) => (e ? reject(e) : resolve())));
const touch = (s, sid, v) => new Promise((resolve, reject) => s.touch(sid, v, (e) => (e ? reject(e) : resolve())));

(async () => {
  console.log('🧪 Session store tests\n');

  console.log('Test 1: write and read within one store');
  let store = new SqliteSessionStore({ path: file });
  await set(store, 'sid-live', makeSession(60000));
  const live = await get(store, 'sid-live');
  check('session round-trips', !!live && live.passport.user.displayName === 'session-test',
    JSON.stringify(live && live.passport));
  const missing = await get(store, 'sid-nope');
  check('unknown sid yields no session', missing === undefined || missing === null, String(missing));

  console.log('\nTest 2: session survives a restart (new store, same file)');
  store.close(); // what a container restart does to the old process
  store = new SqliteSessionStore({ path: file });
  const afterRestart = await get(store, 'sid-live');
  check('session still present after reopen',
    !!afterRestart && afterRestart.passport.user.displayName === 'session-test',
    JSON.stringify(afterRestart && afterRestart.passport));

  console.log('\nTest 3: destroy removes it for good');
  await destroy(store, 'sid-live');
  check('destroyed session is gone', (await get(store, 'sid-live')) == null);
  check('destroy of unknown sid does not throw', await destroy(store, 'sid-never-existed') === undefined);

  console.log('\nTest 4: expired sessions are not served');
  await set(store, 'sid-dead', makeSession(-1000));
  check('expired session reads as empty', (await get(store, 'sid-dead')) == null);
  store.sweep();
  const stillDead = await get(store, 'sid-dead');
  check('sweep leaves nothing behind for the expired sid', stillDead == null);

  console.log('\nTest 5: touch extends the expiry');
  await set(store, 'sid-touch', makeSession(60000));
  const later = makeSession(120000);
  await touch(store, 'sid-touch', later);
  const touched = await get(store, 'sid-touch');
  check('touched session still readable', !!touched);
  const extended = new Date(touched.cookie.expires).getTime();
  check('expiry moved forward', extended > Date.now() + 90000, `expires=${touched.cookie.expires}`);

  console.log('\nTest 6: rows persist on disk');
  store.close();
  const fsSize = fs.existsSync(file) ? fs.statSync(file).size : 0;
  check('session db file exists and is non-empty', fsSize > 0, `size=${fsSize}`);

  console.log(`\n${failures === 0 ? '🎉 All tests passed!' : `💥 ${failures} test(s) failed.`}\n`);
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.rmSync(file + suffix); } catch (e) { /* not created */ }
  }
  process.exit(failures === 0 ? 0 : 1);
})().catch((error) => {
  console.error('\n💥 Session store test crashed:', error);
  try { fs.rmSync(file, { force: true }); } catch (e) { /* ignore */ }
  process.exit(1);
});
