/**
 * SQLite store test suite (schema v1.5.0)
 *
 * Validates the write-through persistence layer in db-sqlite.js:
 *   1. lossless import fidelity (every entity round-trips byte-identical)
 *   2. diff-based saves (only changed rows are written)
 *   3. deletes remove rows and their backup history
 *   4. VACUUM INTO backups are valid databases
 *   5. replaceWithFile restore works
 *
 * Runs entirely against temp copies - never touches the real starwise.db
 * or db.json.
 *
 * Run with:  node test-db-sqlite.js
 * Exits 0 on success, 1 on failure.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { SqliteStore, SCHEMA_VERSION, inspectBackup } = require('./db-sqlite');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starwise-sqlite-test-'));
let failures = 0;

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${label}`);
  } else {
    failures++;
    console.error(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

// Fixture: exercises every shape seen in the real database
function makeState() {
  return {
    starredRepos: [
      {
        id: 101, full_name: 'a/one', description: 'first & "quoted" repo', language: 'Python',
        stargazers_count: 42, forks_count: 3, starred_at: '2025-01-01', updated_at: '2026-01-01',
        aiTags: ['ai', 'cli'], aiTagsGenerated: true, userTags: [], listIds: ['list-1'],
        owner: { login: 'a', id: 7 }, custom_flag: true,
        backup: {
          status: 'success', lastBackup: '2026-01-02', backupCount: 2,
          latestBackupPath: 'C:\\backup\\one.zip', latestVersionId: 'v2', fileSize: 123,
          lastError: null, scheduledUpdates: true, updateInterval: 24,
          versions: [{ id: 'v1', path: 'p1', size: 1 }, { id: 'v2', path: 'p2', size: 2 }]
        }
      },
      {
        id: 202, full_name: 'b/two', language: 'TypeScript', aiTags: [], aiTagsGenerated: false,
        userTags: ['mine'], listIds: [],
        backup: { status: 'none', versions: [] }
      }
    ],
    lists: [
      { id: 'list-1', name: 'Tools', repoCount: 1, repos: [101], extra: { note: 'emoji ✅ and 中文' } },
      { id: 'list-2', name: 'Reading', repoCount: 0 }
    ],
    settings: {
      aiProvider: 'gemini',
      aiModel: null,
      aiModels: { gemini: 'gemini-flash-latest', opencode: null },
      tagColors: { ai: '#58a6ff' },
      enableRateLimitRetry: true
    },
    unstarHistory: [
      { repoId: 999, full_name: 'x/gone', unstarred_at: '2026-02-01', unstar_type: 'manual', details: { language: 'Go' } }
    ],
    dbVersion: SCHEMA_VERSION
  };
}

(async () => {
  console.log(`\n🧪 StarWise SQLite store tests (schema v${SCHEMA_VERSION})\n`);

  const dbFile = path.join(tmpDir, 'starwise.db');

  // --- Test 0: virgin DB must report empty (legacy import gate) ---
  // Regression: open() stamps schema_version on every fresh database, so
  // isEmpty() cannot key off the version row. If a virgin DB reports
  // non-empty, first boot of a JSON-era install skips the one-time import
  // and comes up with 0 repos while db.json sits next to it, untouched.
  console.log('Test 0: virgin DB is empty (legacy import gate)');
  {
    const freshFile = path.join(tmpDir, 'virgin.db');
    const store = new SqliteStore(freshFile).open();
    check('fresh open still records schema version', store.getVersion() === SCHEMA_VERSION);
    check('fresh open reports isEmpty() === true', store.isEmpty() === true,
      'version row alone must not make a DB look initialized');
    store.importAll(makeState());
    check('after import isEmpty() === false', store.isEmpty() === false);
    store.close();
    fs.rmSync(freshFile, { force: true });
  }

  // --- Test 1: import fidelity - every entity must round-trip byte-identical ---
  console.log('\nTest 1: import fidelity (lossless round-trip)');
  {
    const state = makeState();
    const store = new SqliteStore(dbFile).open();
    store.importAll(state);
    const back = store.loadAll();

    check('repo count preserved', back.starredRepos.length === 2);
    check('list count preserved', back.lists.length === 2);
    check('unstar history preserved', back.unstarHistory.length === 1);
    check('schema version recorded', store.getVersion() === SCHEMA_VERSION);
    check('dbVersion surfaces on state', back.dbVersion === SCHEMA_VERSION);

    const reposIdentical = JSON.stringify(back.starredRepos) === JSON.stringify(state.starredRepos);
    check('repos byte-identical (incl. nested backup.versions, emoji, quotes)', reposIdentical,
      reposIdentical ? '' : JSON.stringify(back.starredRepos[0]).slice(0, 300));
    const listsIdentical = JSON.stringify(back.lists) === JSON.stringify(state.lists);
    check('lists byte-identical (incl. nested + unicode)', listsIdentical);
    const settingsIdentical = JSON.stringify(back.settings) === JSON.stringify(state.settings);
    check('settings byte-identical (incl. nested aiModels)', settingsIdentical,
      settingsIdentical ? '' : JSON.stringify(back.settings));
    const unstarIdentical = JSON.stringify(back.unstarHistory) === JSON.stringify(state.unstarHistory);
    check('unstar history byte-identical', unstarIdentical);
    store.close();
  }

  // --- Test 2: diff-based saves write only what changed ---
  console.log('\nTest 2: diff-based saves');
  {
    const store = new SqliteStore(dbFile).open();
    const state = store.loadAll();

    let stats = store.save(state);
    check('no-op save writes nothing',
      stats.repos === 0 && stats.lists === 0 && stats.settings === 0 && !stats.unstar,
      JSON.stringify(stats));

    state.starredRepos[0].stargazers_count = 43;
    state.settings.accentColor = '#238636';
    stats = store.save(state);
    check('one repo + one settings key written', stats.repos === 1 && stats.settings === 1 && stats.lists === 0,
      JSON.stringify(stats));

    state.unstarHistory.push({ repoId: 888, unstarred_at: '2026-03-01', unstar_type: 'auto' });
    state.lists.push({ id: 'list-3', name: 'New', repoCount: 0 });
    stats = store.save(state);
    check('unstar append + new list written', stats.unstar === true && stats.lists === 1 && stats.repos === 0,
      JSON.stringify(stats));

    // Reload and confirm persistence of all three mutations
    const back = store.loadAll();
    check('repo mutation persisted', back.starredRepos.find(r => r.id === 101).stargazers_count === 43);
    check('settings mutation persisted', back.settings.accentColor === '#238636');
    check('unstar append persisted', back.unstarHistory.length === 2);
    check('new list persisted', back.lists.length === 3);
    store.close();
  }

  // --- Test 3: deletes clean rows and backup history ---
  console.log('\nTest 3: deletes');
  {
    const store = new SqliteStore(dbFile).open();
    const state = store.loadAll();
    const beforeVersions = store.db.prepare('SELECT COUNT(*) c FROM backup_versions').get().c;
    check('backup_versions rows exist for repo 101', beforeVersions >= 2, String(beforeVersions));

    state.starredRepos = state.starredRepos.filter(r => r.id !== 101);
    let stats = store.save(state);
    check('repo delete counted', stats.reposDeleted === 1, JSON.stringify(stats));
    check('repo row gone', store.db.prepare('SELECT COUNT(*) c FROM repos WHERE id = 101').get().c === 0);
    check('its backup_versions rows gone',
      store.db.prepare('SELECT COUNT(*) c FROM backup_versions WHERE repo_id = 101').get().c === 0);

    state.settings.tagColors = undefined;
    delete state.settings.tagColors;
    stats = store.save(state);
    check('settings key delete counted', stats.settingsDeleted === 1, JSON.stringify(stats));
    check('settings row gone', store.db.prepare('SELECT COUNT(*) c FROM settings WHERE key = ?').get('tagColors').c === 0);
    store.close();
  }

  // --- Test 4: VACUUM INTO backup + inspectBackup ---
  console.log('\nTest 4: online backup');
  {
    const store = new SqliteStore(dbFile).open();
    store.loadAll();
    const backupFile = path.join(tmpDir, 'db-manual-test.db');
    store.backupTo(backupFile);
    check('backup file written', fs.existsSync(backupFile));
    const counts = inspectBackup(backupFile);
    const expected = store.db.prepare('SELECT COUNT(*) c FROM repos').get().c;
    check('backup counts match live DB', counts.repoCount === expected && counts.listCount === 3,
      JSON.stringify(counts));
    store.close();

    // Backup must open standalone
    const copy = new SqliteStore(backupFile).open();
    check('backup opens as valid DB', copy.loadAll().starredRepos.length === expected);
    copy.close();
  }

  // --- Test 5: replaceWithFile (restore endpoint path) ---
  console.log('\nTest 5: restore via replaceWithFile');
  {
    const store = new SqliteStore(dbFile).open();
    const backupFile = path.join(tmpDir, 'db-manual-test.db');
    const state = store.replaceWithFile(backupFile);
    check('restore reloads state from backup file',
      state.starredRepos.length === store.db.prepare('SELECT COUNT(*) c FROM repos').get().c);
    check('store still writable after restore', (() => {
      state.settings.accentColor = '#a371f7';
      const stats = store.save(state);
      return stats.settings === 1;
    })());
    store.close();
  }

  // --- Test 6: legacy JSON backup inspection ---
  console.log('\nTest 6: inspectBackup on legacy JSON');
  {
    const legacyFile = path.join(tmpDir, 'db-manual-legacy.json');
    fs.writeFileSync(legacyFile, JSON.stringify(makeState()));
    const counts = inspectBackup(legacyFile);
    check('legacy JSON counts read', counts.repoCount === 2 && counts.listCount === 2, JSON.stringify(counts));
  }

  // --- Test 7: conversational search (FTS index) ---
  console.log('\nTest 7: search (FTS5 + substring fallback)');
  {
    const store = new SqliteStore(dbFile).open();
    store.importAll(makeState()); // reset to the known fixture

    let results = store.searchRepos('quoted');
    check('description word finds the repo', results.length === 1 && results[0].id === 101,
      JSON.stringify(results.map(r => r.id)));

    results = store.searchRepos('Tools');
    check('list names are searchable', results.some(r => r.id === 101), JSON.stringify(results.map(r => r.id)));

    results = store.searchRepos('mine');
    check('user tags are searchable', results.some(r => r.id === 202));

    results = store.searchRepos('Python');
    check('language is searchable', results.some(r => r.id === 101));

    results = store.searchRepos('quot'); // partial word: FTS misses, LIKE catches
    check('substring fallback finds partial words', results.some(r => r.id === 101),
      JSON.stringify(results.map(r => r.id)));

    check('no match returns empty', store.searchRepos('zzzqqqxyz').length === 0);

    // The index follows diff saves
    const state = store.loadAll();
    state.starredRepos.find(r => r.id === 101).description = 'a voxel engine with lua scripting';
    store.save(state);
    check('description update is searchable', store.searchRepos('voxel').some(r => r.id === 101));
    check('old description no longer matches', store.searchRepos('quoted').length === 0);

    // Renaming a list refreshes its members' rows
    const state2 = store.loadAll();
    state2.lists.find(l => l.id === 'list-1').name = 'Workshop';
    store.save(state2);
    check('list rename is searchable', store.searchRepos('Workshop').some(r => r.id === 101));
    check('old list name no longer matches', store.searchRepos('Tools').length === 0);

    // Deletes remove the search row
    const state3 = store.loadAll();
    state3.starredRepos = state3.starredRepos.filter(r => r.id !== 202);
    store.save(state3);
    check('deleted repo leaves the index', store.searchRepos('mine').length === 0);
    store.close();
  }

  // --- Test 8: chat conversations & messages ---
  console.log('\nTest 8: chat storage');
  {
    const store = new SqliteStore(dbFile).open();
    store.createConversation('conv-1', 'find the voxel repo');
    store.addMessage('conv-1', 'user', 'where is the voxel repo?', null);
    store.addMessage('conv-1', 'assistant', 'It is a/one.', [101]);
    const msgs = store.getMessages('conv-1');
    check('messages round-trip', msgs.length === 2 && msgs[0].role === 'user' && msgs[1].role === 'assistant');
    check('repo ids preserved', JSON.stringify(msgs[1].repoIds) === '[101]', JSON.stringify(msgs[1].repoIds));
    const convs = store.listConversations();
    check('conversation listed with message count', convs.length === 1 && convs[0].message_count === 2,
      JSON.stringify(convs));
    store.deleteConversation('conv-1');
    check('delete removes conversation and messages',
      store.listConversations().length === 0 && store.getMessages('conv-1').length === 0);
    store.close();
  }

  fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3 });
  console.log(`\n${failures === 0 ? '🎉 All tests passed!' : `💥 ${failures} test(s) failed.`}\n`);
  process.exit(failures === 0 ? 0 : 1);
})().catch(error => {
  console.error('\n💥 Test suite crashed:', error);
  try { fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 3 }); } catch (e) { /* locked handle; temp dir */ }
  process.exit(1);
});
