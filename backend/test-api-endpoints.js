/**
 * AI provider API test suite (schema v1.4.0)
 *
 * Boots the real backend on a test port with an authentication shim, then
 * verifies:
 *   1. GET  /api/ai/providers            - 6 providers, kinds, defaults, config flags
 *   2. GET  /api/ai/models?provider=X    - real model lists for every provider
 *   3. POST /api/ai/provider             - per-provider model map round-trip
 *   4. POST /api/repos/:id/suggest-tags  - real E2E runs: opencode CLI tagging
 *      (incl. shell-metacharacter injection checks: &, ", emoji, CJK)
 *   5. POST /api/repos/:id/suggest-tags  - one gemini run (schema + JSON parse path)
 *   6. original settings restored afterwards
 *  11. GET  /api/export                  - full backup download returns the
 *      live database as JSON (regression: used to stream the legacy db.json,
 *      which no longer exists once SQLite owns the data)
 *
 * Test modes:
 *   node test-api-endpoints.js                  deterministic core (CI default)
 *   AI_LIVE_TESTS=1 node test-api-endpoints.js  + real AI providers, GitHub
 *      trending, opencode CLI and LM Studio (needs working keys in .env)
 *   Live-only sections print a skip line when the flag is off, so CI never
 *   depends on a third party being up (Google 503s, opencode timeouts).
 *
 * Auth shim: express-session is replaced in require.cache with a middleware
 * that sets req.user. passport.initialize() defines isAuthenticated() to
 * check req.user, so every ensureAuth route passes. Production code is
 * untouched; OAuth/session flows are not exercised.
 *
 * Uses the real backend/db.json: it migrates 1.3.0 → 1.4.0 on boot, and a
 * pre-migration backup is written by runDatabaseMigrations() (plus the
 * manual db.json.backup-pre-1.4.0.json kept from setup).
 *
 * Run with:  node test-api-endpoints.js
 * Exits 0 on success, 1 on failure.
 */
process.env.PORT = process.env.TEST_PORT || '4100';

// Live sections (real AI providers, GitHub trending, opencode CLI) are opt-in
// so CI stays deterministic - see the header comment.
const LIVE = process.env.AI_LIVE_TESTS === '1';
const SKIP = '⏭️  skipped (set AI_LIVE_TESTS=1)';

const Module = require('module');
const fs = require('fs');
const path = require('path');

// --- Authentication shim (see header) ---
const sessionPath = require.resolve('express-session');
const fakeSession = new Module(sessionPath, null);
fakeSession.filename = sessionPath;
fakeSession.loaded = true;
fakeSession.exports = function fakeExpressSession() {
  return (req, res, next) => {
    // Test 12 sends this header to exercise the real ensureAuth guards: the
    // request keeps its session middleware but carries no user, exactly like a
    // logged-out visitor hitting a protected route.
    if (req.headers['x-test-unauthenticated'] !== '1') {
      req.user = { displayName: 'api-test', accessToken: 'test-token' };
    }
    req.session = { destroy: (cb) => cb && cb() };
    next();
  };
};
require.cache[sessionPath] = fakeSession;

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const DB_PATH = path.join(__dirname, 'db.json');

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${label}`);
  } else {
    failures++;
    console.error(`  ❌ ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function get(p, timeoutMs = 60000) {
  try {
    const res = await fetch(BASE + p, { signal: AbortSignal.timeout(timeoutMs) });
    let data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON body */ }
    return { status: res.status, data };
  } catch (error) {
    // Timeouts/network errors surface as failed checks, never as a suite crash
    return { status: 0, data: { error: String(error.message || error) } };
  }
}

async function post(p, body, timeoutMs = 60000) {
  try {
    const res = await fetch(BASE + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(timeoutMs)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON body */ }
    return { status: res.status, data };
  } catch (error) {
    return { status: 0, data: { error: String(error.message || error) } };
  }
}

// Generic request used by the auth-guard tests: arbitrary method + headers.
async function req(method, p, body, headers = {}, timeoutMs = 15000) {
  try {
    const res = await fetch(BASE + p, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON body */ }
    return { status: res.status, data, headers: Object.fromEntries(res.headers.entries()) };
  } catch (error) {
    return { status: 0, data: { error: String(error.message || error) }, headers: {} };
  }
}

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await get('/api/app-version', 2000);
      if (r.status === 200) return;
    } catch (e) { /* not up yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('server did not start within 40s');
}

function readDisk() {
  // v1.5.0+: state lives in SQLite (starwise.db). Fallback to the legacy
  // JSON file for setups that have not been imported yet.
  const { SqliteStore } = require('./db-sqlite');
  const sqlPath = path.join(__dirname, 'starwise.db');
  if (fs.existsSync(sqlPath)) {
    const store = new SqliteStore(sqlPath).open();
    try {
      return store.loadAll();
    } finally {
      store.close();
    }
  }
  return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
}

// Which env key gates each API provider (empty value = provider not configured)
const KEY_FOR = {
  gemini: 'API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  nvidia: 'NVIDIA_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  xiaomi: 'XIAOMI_API_KEY'
};
function envValue(name) {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return ''; // CI may run without a .env at all
  const text = fs.readFileSync(file, 'utf8');
  // [ \t]* (not \s*) so the pattern can never cross into the next line
  const m = text.match(new RegExp(`^[ \\t]*${name}[ \\t]*=[ \\t]*(.*)$`, 'm'));
  return m ? m[1].trim() : '';
}

// Boot the backend (listens on the test port, runs pending migrations)
require('./index.js');

(async () => {
  console.log(`\n🧪 StarWise AI provider API tests (port ${process.env.PORT}, mode: ${LIVE ? 'LIVE' : 'deterministic'})\n`);

  await waitForServer();

  const onDisk = readDisk();
  const initial = {
    provider: onDisk.settings?.aiProvider || 'gemini',
    aiModels: { ...(onDisk.settings?.aiModels || {}) },
    aiModel: onDisk.settings?.aiModel ?? null,
    dbVersion: onDisk.dbVersion
  };
  console.log(`Baseline: dbVersion=${initial.dbVersion} provider=${initial.provider} aiModels=${JSON.stringify(initial.aiModels)}`);
  const { SCHEMA_VERSION } = require('./db-sqlite');
  check('db migrated to current schema on boot', initial.dbVersion === SCHEMA_VERSION,
    `got ${initial.dbVersion}, want ${SCHEMA_VERSION}`);

  // --- Test 1: providers endpoint ---
  console.log('\nTest 1: GET /api/ai/providers');
  {
    const { status, data } = await get('/api/ai/providers');
    check('HTTP 200', status === 200, `got ${status}`);
    const names = (data.providers || []).map(p => p.name);
    check('9 providers listed', names.length === 9, JSON.stringify(names));
    check('opencode provider present', names.includes('opencode'));
    check('deepseek and xiaomi providers present', names.includes('deepseek') && names.includes('xiaomi'));
    check('lmstudio provider present as kind:local',
      (data.providers || []).some(p => p.name === 'lmstudio' && p.kind === 'local'));
    const opencode = (data.providers || []).find(p => p.name === 'opencode');
    check('opencode is kind:cli', opencode?.kind === 'cli', JSON.stringify(opencode));
    if (LIVE) {
      check('opencode detected as installed', opencode?.configured === true);
    } else {
      console.log(`  ${SKIP}: opencode detection`);
    }
    const apis = (data.providers || []).filter(p => p.kind === 'api');
    check('other 7 are kind:api', apis.length === 7, JSON.stringify(apis.map(p => `${p.name}:${p.kind}`)));
    check('configured flags match .env key presence',
      apis.every(p => p.configured === !!envValue(KEY_FOR[p.name])),
      JSON.stringify(apis.map(p => `${p.name}:${p.configured}(want ${!!envValue(KEY_FOR[p.name])})`)));
    check('defaults map has all 9 entries',
      data.defaults && Object.keys(data.defaults).length === 9, JSON.stringify(data.defaults));
    check('currentModels is an object',
      data.currentModels && typeof data.currentModels === 'object', JSON.stringify(data.currentModels));
    check('currentProvider is a known provider', names.includes(data.currentProvider), String(data.currentProvider));
  }

  // --- Test 2: model lists for every provider ---
  console.log('\nTest 2: GET /api/ai/models per provider');
  const modelChecks = {
    gemini: m => m.length > 10 &&
      m.every(x => x.id.startsWith('gemini-') && !/(image|tts|transcribe|nano-banana|robotics|embedding)/i.test(x.id)),
    openai: m => m.length > 10 && m.every(x => typeof x.id === 'string'),
    anthropic: m => m.length > 0 && m.every(x => typeof x.id === 'string' && x.name),
    openrouter: m => m.length > 50 && m.every(x => typeof x.id === 'string' && x.name),
    nvidia: m => m.length > 5 && m.every(x => typeof x.id === 'string'),
    deepseek: m => m.length >= 1 && m.every(x => typeof x.id === 'string' && x.name),
    xiaomi: m => m.length >= 3 && m.every(x => x.id.startsWith('mimo-')),
    lmstudio: m => m.length >= 1 && m.every(x => typeof x.id === 'string'),
    opencode: m => m.length > 50 && m.every(x => x.id.includes('/'))
  };
  for (const provider of Object.keys(modelChecks)) {
    const { status, data } = await get(`/api/ai/models?provider=${provider}`, 60000);
    const models = (data && data.models) || [];
    if (provider === 'lmstudio') {
      // The local server may or may not be running in the test environment -
      // both a real model list and a clear "not reachable" error are correct.
      const ok = (status === 200 && modelChecks.lmstudio(models))
        || (status === 502 && /LM Studio/i.test((data && data.error) || ''));
      check('lmstudio: lists local models or reports server not running', ok,
        `status=${status} err=${(data && data.error) || ''}`);
      continue;
    }
    // opencode needs no key - it is gated on CLI detection instead
    const configured = provider === 'opencode' ? true : !!envValue(KEY_FOR[provider]);
    if (configured && !LIVE) {
      // Key present but live mode off: never call out to a third party.
      console.log(`  ${SKIP}: ${provider} live model list`);
    } else if (configured) {
      check(`${provider}: HTTP 200, ${models.length} models`,
        status === 200 && modelChecks[provider](models),
        `status=${status} err=${(data && data.error) || ''}`);
    } else {
      // No key: the endpoint must fail with a clear, actionable message
      check(`${provider}: clear 502 "not configured" error (no key in .env)`,
        status === 502 && /not configured/i.test((data && data.error) || ''),
        `status=${status} err=${(data && data.error) || ''}`);
    }
  }
  {
    const { status } = await get('/api/ai/models?provider=bogus');
    check('unknown provider rejected with 400', status === 400, `got ${status}`);
  }
  if (LIVE) {
    const { data } = await get('/api/ai/models?provider=opencode');
    check('repeat request served from 30-min cache', data && data.cached === true, JSON.stringify(data && data.cached));
  } else {
    console.log(`  ${SKIP}: cache-hit check (needs a prior live list)`);
  }

  // --- Test 3: per-provider model map round-trip ---
  console.log('\nTest 3: POST /api/ai/provider (model map round-trip)');
  const TEST_OPENCODE_MODEL = 'nvidia/minimaxai/minimax-m3.1-flash';
  const testModels = { ...initial.aiModels, opencode: TEST_OPENCODE_MODEL, gemini: 'gemini-flash-latest' };
  {
    const { status, data } = await post('/api/ai/provider', {
      provider: 'opencode',
      model: TEST_OPENCODE_MODEL,
      models: testModels
    });
    check('save accepted', status === 200 && data && data.success === true, JSON.stringify(data));

    const { data: p1 } = await get('/api/ai/providers');
    check('currentProvider switched to opencode', p1.currentProvider === 'opencode', p1.currentProvider);
    check('currentModels.opencode persisted',
      p1.currentModels && p1.currentModels.opencode === TEST_OPENCODE_MODEL,
      JSON.stringify(p1.currentModels));
    check('currentModel resolves for opencode', p1.currentModel === TEST_OPENCODE_MODEL, String(p1.currentModel));

    const disk = readDisk();
    check('aiModels written to db.json',
      disk.settings && disk.settings.aiModels && disk.settings.aiModels.opencode === TEST_OPENCODE_MODEL,
      JSON.stringify(disk.settings && disk.settings.aiModels));
    check('legacy aiModel kept in sync', (disk.settings && disk.settings.aiModel) === TEST_OPENCODE_MODEL,
      String(disk.settings && disk.settings.aiModel));
  }

  // --- Test 4: real E2E tagging through the opencode CLI ---
  console.log('\nTest 4: E2E suggest-tags via opencode CLI (incl. injection cases)');
  if (!LIVE) {
    console.log(`  ${SKIP}: live tagging E2E`);
  } else {
    const tagCases = [
      { id: 1162410458, name: 'Thysrael/Horizon', why: '& + emoji + CJK in description' },
      { id: 1016146514, name: 'breschio/drawbridge', why: 'double quote in description' }
    ];
    for (const c of tagCases) {
      const started = Date.now();
      // 240s: the opencode provider self-kills at 150s and then falls back to
      // gemini, so the call can legitimately run longer than the CLI timeout
      const { status, data } = await post(`/api/repos/${c.id}/suggest-tags`, {}, 240000);
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      const tags = data && data.aiTags;
      check(`${c.name} [${c.why}]: HTTP 200 in ${secs}s`, status === 200,
        `status=${status} body=${JSON.stringify(data).slice(0, 300)}`);
      check(`${c.name}: aiTagsGenerated=true`, !!(data && data.aiTagsGenerated === true));
      check(`${c.name}: 1-8 string tags`,
        Array.isArray(tags) && tags.length >= 1 && tags.length <= 8 && tags.every(t => typeof t === 'string'),
        JSON.stringify(tags));
      check(`${c.name}: no "tagging-error" fallback`,
        Array.isArray(tags) && !tags.includes('tagging-error'), JSON.stringify(tags));
      if (Array.isArray(tags)) console.log(`    → ${tags.join(', ')}`);
    }
  }

  // --- Test 5: gemini path (response schema + tolerant JSON parse) ---
  console.log('\nTest 5: E2E suggest-tags via gemini (default-model fallback path)');
  if (!LIVE) {
    console.log(`  ${SKIP}: live gemini tagging`);
  } else {
    // gemini: null in the map -> resolveModel() falls back to PROVIDER_DEFAULTS
    await post('/api/ai/provider', {
      provider: 'gemini',
      model: null,
      models: { ...testModels, gemini: null }
    });
    const started = Date.now();
    const { status, data } = await post('/api/repos/332880689/suggest-tags', {}, 150000);
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    const tags = data && data.aiTags;
    check(`coolify: HTTP 200 in ${secs}s`, status === 200,
      `status=${status} body=${JSON.stringify(data).slice(0, 300)}`);
    check('coolify: aiTagsGenerated=true', !!(data && data.aiTagsGenerated === true));
    check('coolify: 1-8 string tags',
      Array.isArray(tags) && tags.length >= 1 && tags.length <= 8 && tags.every(t => typeof t === 'string'),
      JSON.stringify(tags));
    if (Array.isArray(tags)) console.log(`    → ${tags.join(', ')}`);
  }

  // --- Test 5b: E2E suggest-tags via LM Studio (skips when not running) ---
  console.log('\nTest 5b: E2E suggest-tags via LM Studio (local server)');
  {
    const probe = await get('/api/ai/models?provider=lmstudio');
    if (probe.status !== 200) {
      console.log('  ⏭️  LM Studio server not running - skipped');
    } else {
      // model: null exercises the auto-pick (instruct-model preference)
      await post('/api/ai/provider', {
        provider: 'lmstudio',
        model: null,
        models: { ...testModels, lmstudio: null }
      });
      const started = Date.now();
      const { status, data } = await post('/api/repos/332880689/suggest-tags', {}, 240000);
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      const tags = data && data.aiTags;
      check(`coolify via lmstudio: HTTP 200 in ${secs}s`, status === 200,
        `status=${status} body=${JSON.stringify(data).slice(0, 300)}`);
      check('coolify via lmstudio: aiTagsGenerated=true', !!(data && data.aiTagsGenerated === true));
      check('coolify via lmstudio: 1-8 string tags',
        Array.isArray(tags) && tags.length >= 1 && tags.length <= 8 && tags.every(t => typeof t === 'string'),
        JSON.stringify(tags));
      if (Array.isArray(tags)) console.log(`    → ${tags.join(', ')}`);
    }
  }

  // --- Test 7: AI chat - conversational repo finder ---
  console.log('\nTest 7: AI chat (retrieval + provider + fallback)');
  {
    // Deterministic retrieval - only assertable when the DB has repos
    // (a fresh CI runner boots with an empty database).
    const search = await get('/api/chat/search?q=glances&limit=10');
    if ((readDisk().starredRepos || []).length > 0) {
      check('search finds the monitoring tool',
        (search.data?.results || []).some(r => r.full_name === 'nicolargo/glances'),
        JSON.stringify((search.data?.results || []).map(r => r.full_name).slice(0, 5)));
    } else {
      console.log(`  ${SKIP}: chat search (empty database in this run)`);
    }

    if (!LIVE) {
      console.log(`  ${SKIP}: live chat turns + history`);
    } else {
      // One real chat turn - a model answer or the graceful fallback both pass
      const t0 = Date.now();
      const chat = await post('/api/chat', { message: 'Find the system monitoring tool called glances in my collection' }, 240000);
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      const convId = chat.data?.conversationId;
      check(`chat turn answered in ${secs}s`,
        chat.status === 200 && typeof chat.data?.reply === 'string' && chat.data.reply.length > 0,
        `status=${chat.status} body=${JSON.stringify(chat.data).slice(0, 200)}`);
      const chatRepos = chat.data?.repos || [];
      check('chat references the right repo (or names it in the reply)',
        chatRepos.some(r => r.full_name === 'nicolargo/glances') || /glances/i.test(chat.data?.reply || ''),
        JSON.stringify(chatRepos.map(r => r.full_name)));
      check('chat returns a conversation id', typeof convId === 'string' && convId.length > 0);

      // No-match turn in the same conversation (exercises history too)
      const empty = await post('/api/chat', { message: 'zzzqqqxyz totally-nonexistent-widget-thing', conversationId: convId }, 240000);
      check('no-match turn still gets a helpful reply',
        empty.status === 200 && (empty.data?.reply || '').length > 0, `status=${empty.status}`);

      // History persistence
      const convs = await get('/api/chat/conversations');
      check('conversation listed with 4 messages',
        (convs.data || []).some(c => c.id === convId && c.message_count === 4),
        JSON.stringify((convs.data || []).map(c => ({ id: c.id, n: c.message_count }))));
      const full = await get(`/api/chat/conversations/${convId}`);
      const msgs = full.data?.messages || [];
      check('history round-trips with roles',
        msgs.length === 4 && msgs[0].role === 'user' && msgs[1].role === 'assistant');

      // Cleanup (also exercises delete)
      const d = await fetch(`${BASE}/api/chat/conversations/${convId}`, { method: 'DELETE' });
      check('conversation deleted (cleanup)', d.status === 200);
      const after = await get('/api/chat/conversations');
      check('conversation gone after delete', !(after.data || []).some(c => c.id === convId));
    }
  }

  // --- Test 8: AI-Organize smoke (proposal generated, then discarded) ---
  console.log('\nTest 8: AI-Organize smoke (proposal only, never applied)');
  if (!LIVE) {
    console.log(`  ${SKIP}: live AI-Organize`);
  } else {
    const start = await post('/api/ai/organize', { scope: 'all', maxRepos: 5 });
    check('organize started', start.status === 200 || start.status === 202, `status=${start.status}`);
    let state = null;
    for (let i = 0; i < 120; i++) {
      await new Promise(r => setTimeout(r, 2500));
      state = (await get('/api/ai/organize/status')).data;
      if (state && !state.isRunning) break;
    }
    check('organize settled without error',
      !!(state && !state.isRunning && !state.error),
      JSON.stringify((state && state.error) || 'still running'));
    const proposed = (state && state.results) || [];
    check('proposal produced valid list shapes',
      proposed.length >= 1 && proposed.every(l => l.name && Array.isArray(l.repos)),
      JSON.stringify(proposed.map(l => ({ n: l.name, r: (l.repos || []).length }))));
    const covered = new Set(proposed.flatMap(l => (l.repos || []).map(r => r.id)));
    check('proposal assigns the sampled repos', covered.size >= 1, `covered ${covered.size}`);
    await post('/api/ai/organize/clear'); // never applied - zero data change
  }

  // --- Test 9: Discovery API (trending + picks + feedback) ---
  console.log('\nTest 9: Discovery API');
  if (!LIVE) {
    console.log(`  ${SKIP}: live discover (GitHub trending + AI curation)`);
  } else {
    const d1 = await get('/api/discover');
    check('discover returns both sections',
      d1.status === 200 && Array.isArray(d1.data?.trending) && Array.isArray(d1.data?.foryou),
      `status=${d1.status}`);
    check('discover reports the interest profile',
      d1.data?.profile && Array.isArray(d1.data.profile.languages) && Array.isArray(d1.data.profile.tags),
      JSON.stringify(d1.data?.profile || null).slice(0, 120));
    const all = [...(d1.data?.trending || []), ...(d1.data?.foryou || [])];
    check('every candidate carries a reason line',
      all.every(c => typeof c.reason === 'string' && c.reason.length > 0),
      JSON.stringify(all.map(c => c.reason).slice(0, 3)));

    // second call is served from the 6h cache
    const d2 = await get('/api/discover');
    check('second call served from cache', d2.data?.cached === true, JSON.stringify(d2.data?.cached));

    // "not interested" round-trip: hidden list updates and the name is gone
    const HIDE = 'test/discovery-hidden-repo';
    const hide = await post('/api/discover/feedback', { full_name: HIDE, action: 'hide' });
    check('not-interested feedback accepted', hide.status === 200 && hide.data?.success === true);
    const d3 = await get('/api/discover');
    check('hidden name appears in the hidden list', (d3.data?.hidden || []).includes(HIDE),
      JSON.stringify(d3.data?.hidden || []));
    check('hidden name absent from results',
      ![...(d3.data?.trending || []), ...(d3.data?.foryou || [])].some(c => c.full_name === HIDE));
    const show = await post('/api/discover/feedback', { full_name: HIDE, action: 'show' });
    check('feedback removable (show again)', show.status === 200 && show.data?.success === true);

    // star validation
    const starBad = await post('/api/discover/star', {});
    check('star without candidate rejected', starBad.status === 400, `status=${starBad.status}`);
  }

  // --- Test 10: analytics summary (legacy + new Insights stats) ---
  console.log('\nTest 10: GET /api/analytics/summary + /activity');
  {
    const a = await get('/api/analytics/summary');
    check('summary returns 200', a.status === 200, `status=${a.status}`);
    const d = a.data || {};

    // Legacy fields the old dashboard consumed
    check('legacy: totalStars is a number', typeof d.totalStars === 'number', String(d.totalStars));
    check('legacy: topLanguages array', Array.isArray(d.topLanguages));
    check('legacy: activityTrend array', Array.isArray(d.activityTrend));
    check('legacy: topTags array', Array.isArray(d.topTags));

    // New: collection health
    const h = d.health;
    check('health: present with 4 counts',
      h && ['total', 'tagged', 'listed', 'backedUp'].every(k => Number.isFinite(h[k])),
      JSON.stringify(h || null));
    check('health.total matches totalStars', h && h.total === d.totalStars,
      `health=${h?.total} stars=${d.totalStars}`);
    check('health: counts never exceed total',
      h && h.tagged <= h.total && h.listed <= h.total && h.backedUp <= h.total,
      JSON.stringify(h || null));

    // New: lists breakdown
    const lb = d.listsBreakdown;
    check('listsBreakdown: counts present',
      lb && Number.isFinite(lb.total) && Number.isFinite(lb.aiCount) && Number.isFinite(lb.manualCount),
      JSON.stringify(lb || null));
    check('listsBreakdown: ai + manual = total',
      lb && lb.aiCount + lb.manualCount === lb.total,
      `ai=${lb?.aiCount} manual=${lb?.manualCount} total=${lb?.total}`);
    check('listsBreakdown: top array with size + flag',
      Array.isArray(lb?.top) && lb.top.every(l => typeof l.name === 'string' &&
        Number.isFinite(l.size) && typeof l.isAIGenerated === 'boolean'),
      JSON.stringify((lb?.top || []).slice(0, 3)));

    // New: top repos leaderboard
    check('topRepos: array of at most 10',
      Array.isArray(d.topRepos) && d.topRepos.length <= 10, `len=${d.topRepos?.length}`);
    check('topRepos: each row well-formed',
      (d.topRepos || []).every(r => typeof r.full_name === 'string' &&
        Number.isFinite(r.stargazers_count)),
      JSON.stringify((d.topRepos || []).slice(0, 2)));
    const stars = (d.topRepos || []).map(r => r.stargazers_count);
    check('topRepos: sorted by stars descending',
      stars.every((v, i) => i === 0 || stars[i - 1] >= v), JSON.stringify(stars));

    // New: backup stats
    const b = d.backupStats;
    check('backupStats: counts present',
      b && Number.isFinite(b.successCount) && Number.isFinite(b.errorCount) &&
        Number.isFinite(b.scheduledCount) && b.statuses && typeof b.statuses === 'object',
      JSON.stringify(b || null));
    const statusSum = Object.values(b?.statuses || {}).reduce((s, n) => s + n, 0);
    check('backupStats: statuses sum to totalStars', statusSum === d.totalStars,
      `sum=${statusSum} stars=${d.totalStars}`);

    // Activity range endpoint feeds the segmented chart
    const act = await get('/api/analytics/activity?range=1m');
    check('activity 1m returns array of {date,count}',
      act.status === 200 && Array.isArray(act.data) &&
        act.data.every(p => typeof p.date === 'string' && Number.isFinite(p.count)),
      `status=${act.status} len=${act.data?.length}`);
  }

  // --- Test 6: restore original settings ---
  console.log('\nTest 6: restore original settings');
  {
    const restoreModels = { ...initial.aiModels };
    [...Object.keys(testModels), 'gemini'].forEach(k => {
      if (!(k in initial.aiModels)) restoreModels[k] = null;
    });
    const { status } = await post('/api/ai/provider', {
      provider: initial.provider,
      model: initial.aiModel,
      models: restoreModels
    });
    check('restore accepted', status === 200, `got ${status}`);

    const disk = readDisk();
    const s = disk.settings || {};
    check('provider restored', s.aiProvider === initial.provider, String(s.aiProvider));
    check('legacy aiModel restored', (s.aiModel ?? null) === initial.aiModel, String(s.aiModel));
    const strays = Object.entries(s.aiModels || {})
      .filter(([k, v]) => v !== null && v !== undefined && !(k in initial.aiModels));
    check('no stray model entries left behind', strays.length === 0, JSON.stringify(strays));
    const lost = Object.keys(initial.aiModels).filter(k => s.aiModels && s.aiModels[k] !== initial.aiModels[k]);
    check('original model selections preserved', lost.length === 0, JSON.stringify(lost));
  }

  // --- Test 7: full export downloads the live database as JSON ---
  // Regression: GET /api/export used to res.sendFile(dbPath) - the legacy
  // db.json - which does not exist under SQLite, so the UI's "Full Export"
  // button 404/500'd in the published image and in source runs alike.
  console.log('\nTest 11: GET /api/export (full backup download)');
  {
    const res = await fetch(`${BASE}/api/export`, { signal: AbortSignal.timeout(30000) });
    check('HTTP 200', res.status === 200, `got ${res.status}`);
    check('Content-type: application/json',
      String(res.headers.get('content-type') || '').includes('application/json'),
      String(res.headers.get('content-type')));
    check('attachment filename starwise_backup.json',
      /starwise_backup\.json/.test(String(res.headers.get('content-disposition') || '')),
      String(res.headers.get('content-disposition')));
    let body = null;
    try { body = await res.json(); } catch (e) { /* non-JSON body */ }
    check('body parses with starredRepos + lists arrays',
      body && Array.isArray(body.starredRepos) && Array.isArray(body.lists),
      body ? `repos=${Array.isArray(body.starredRepos) ? body.starredRepos.length : typeof body.starredRepos}` : 'no body');
    const disk = readDisk();
    check('export repo count matches database',
      body && Array.isArray(body.starredRepos) &&
        body.starredRepos.length === (disk.starredRepos || []).length,
      `export=${body?.starredRepos?.length} db=${(disk.starredRepos || []).length}`);
    check('export list count matches database',
      body && Array.isArray(body.lists) && body.lists.length === (disk.lists || []).length,
      `export=${body?.lists?.length} db=${(disk.lists || []).length}`);
    check('export carries settings and schema version',
      !!(body && body.settings) && typeof body.dbVersion === 'string',
      `settings=${!!body?.settings} dbVersion=${body?.dbVersion}`);
  }

  // --- Test 12: every protected route rejects an unauthenticated request ---
  // Regression net for the auth guards: if a `ensureAuth` is ever dropped, the
  // route silently becomes public and nothing else in this suite would notice.
  // Bodies are deliberately empty/invalid so a hypothetical unguarded route
  // fails validation (400) instead of mutating the user's data.
  console.log('\nTest 12: unauthenticated requests are rejected (401)');
  {
    const NOAUTH = { 'x-test-unauthenticated': '1' };
    const cases = [
      ['GET', '/api/user'],
      ['GET', '/api/export'],
      ['POST', '/api/export/selective', {}],
      ['GET', '/api/backups'],
      ['GET', '/api/backups/db'],
      ['GET', '/api/backups/db/no-such-file.json/download'],
      ['POST', '/api/backups/db/no-such-file.json/restore', {}],
      ['DELETE', '/api/backups/db/no-such-file.json'],
      ['POST', '/api/repos/999999999/suggest-tags', {}],
      ['POST', '/api/ai/provider', {}],
      ['POST', '/api/ai/organize/clear', {}],
      ['POST', '/api/ai/organize/apply', {}],
      ['POST', '/api/lists', {}],
      ['DELETE', '/api/lists/no-such-list'],
      ['POST', '/api/chat', {}],
      ['POST', '/api/discover/star', {}],
      ['POST', '/api/discover/feedback', {}]
    ];
    for (const [method, path, body] of cases) {
      const r = await req(method, path, body, NOAUTH, 15000);
      check(`${method} ${path} -> 401`, r.status === 401, `got ${r.status}`);
    }

    // Same request WITH a session must succeed - proves the probe actually
    // exercises the guard rather than every route being broken.
    const authed = await req('GET', '/api/export', undefined, {}, 30000);
    check('control: same route passes when authenticated', authed.status === 200, `got ${authed.status}`);
  }

  // --- Test 13: rate limiting + security headers ---
  // Kept last: it deliberately exhausts the per-IP budget.
  console.log('\nTest 13: rate limiting (300/min default) and security headers');
  {
    const probe = await req('GET', '/api/app-version', undefined, {}, 10000);
    const h = probe.headers;
    check('API responses carry RateLimit-Limit header',
      'ratelimit-limit' in h, JSON.stringify(Object.keys(h).filter(k => k.includes('ratelimit'))));
    check('helmet sets X-Content-Type-Options: nosniff',
      h['x-content-type-options'] === 'nosniff', String(h['x-content-type-options']));
    const csp = h['content-security-policy'] || '';
    check('Content-Security-Policy present', csp.length > 0);
    check('CSP allows GitHub avatars', /avatars\.githubusercontent\.com/.test(csp), csp.slice(0, 160));
    check('CSP does NOT force HTTPS upgrades (LAN http:// deployments)',
      !/upgrade-insecure-requests/.test(csp));

    // Lower the ceiling at runtime (the limit is read per request) and prove
    // the limiter actually rejects instead of only emitting headers.
    process.env.RATE_LIMIT_MAX = '5';
    let over = null;
    for (let i = 0; i < 15 && !over; i++) {
      const x = await req('GET', '/api/app-version', undefined, {}, 5000);
      if (x.status === 429) over = x;
    }
    process.env.RATE_LIMIT_MAX = '300';
    check('exceeding the limit returns 429', !!over, 'no429 seen');
    check('429 body explains itself',
      !!(over && over.data && /too many/i.test(String(over.data.error))),
      JSON.stringify(over && over.data));
  }

  console.log(`\n${failures === 0 ? '🎉 All tests passed!' : `💥 ${failures} test(s) failed.`}\n`);
  // Let any in-flight saveDb() writes flush before the process dies
  await new Promise(r => setTimeout(r, 1000));
  process.exit(failures === 0 ? 0 : 1);
})().catch(async error => {
  console.error('\n💥 Test suite crashed:', error);
  await new Promise(r => setTimeout(r, 1000));
  process.exit(1);
});
