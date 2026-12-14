'use strict';
/**
 * SQLite persistence layer for StarWise (schema v1.6.0).
 *
 * Design: write-through with a compatibility mind. The in-memory `db` object
 * stays the working model exactly as before; this module persists entities
 * row-by-row and reloads them losslessly:
 *
 *   - `data_json` holds the EXACT entity JSON (source of truth, lossless
 *     round-trip - no field can ever be dropped by a mapping mistake).
 *   - Shadow columns duplicate a few queryable fields (language, stars,
 *     tags...) for future SQL search/pagination. They are never used to
 *     reconstruct entities.
 *   - `backup_versions` is a real table so per-repo backup history can grow
 *     without bloating the entity rows.
 *   - `repos_fts` (FTS5) powers conversational repo search and is kept in
 *     sync by the diff-save (it already knows which repos changed).
 *   - `chat_conversations` / `chat_messages` back the in-app AI chat.
 *
 * `save()` diffs against the snapshot taken at load/import time and writes
 * only changed rows inside one transaction, so the old "rewrite the whole
 * 2 MB JSON file on every change" cost is gone.
 */

const Database = require('better-sqlite3');
const fs = require('fs');

const SCHEMA_VERSION = '1.8.0';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_version (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS repos (
  id INTEGER PRIMARY KEY,
  data_json TEXT NOT NULL,
  full_name TEXT,
  description TEXT,
  language TEXT,
  stargazers_count INTEGER,
  forks_count INTEGER,
  starred_at TEXT,
  updated_at TEXT,
  ai_tags_json TEXT,
  backup_status TEXT,
  backup_count INTEGER
);
CREATE INDEX IF NOT EXISTS idx_repos_language ON repos(language);
CREATE INDEX IF NOT EXISTS idx_repos_stars ON repos(stargazers_count);
CREATE TABLE IF NOT EXISTS backup_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo_id INTEGER NOT NULL,
  idx INTEGER NOT NULL,
  data_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_backup_versions_repo ON backup_versions(repo_id);
CREATE TABLE IF NOT EXISTS lists (
  id TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  name TEXT,
  repo_count INTEGER
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS unstar_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  data_json TEXT NOT NULL,
  repo_id INTEGER,
  unstarred_at TEXT,
  unstar_type TEXT
);
CREATE TABLE IF NOT EXISTS discover_cache (
  key TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS discover_feedback (
  full_name TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_conversations (
  id TEXT PRIMARY KEY,
  title TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  repo_ids_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_conv ON chat_messages(conversation_id);
CREATE VIRTUAL TABLE IF NOT EXISTS repos_fts USING fts5(
  full_name,
  description,
  tags,
  language,
  list_names
);
`;

function emptySnapshot() {
  return { repos: new Map(), lists: new Map(), settings: new Map(), unstar: '' };
}

function buildSnapshot(state) {
  const snap = emptySnapshot();
  for (const repo of state.starredRepos || []) {
    snap.repos.set(String(repo.id), JSON.stringify(repo));
  }
  for (const list of state.lists || []) {
    snap.lists.set(String(list.id), JSON.stringify(list));
  }
  const settings = state.settings || {};
  for (const key of Object.keys(settings)) {
    snap.settings.set(key, JSON.stringify(settings[key]));
  }
  snap.unstar = JSON.stringify(state.unstarHistory || []);
  return snap;
}

// Conversational search: drop glue words so "which repo was the voxel game
// engine one" becomes the meaningful tokens (voxel, game, engine)
const SEARCH_STOPWORDS = new Set([
  'the', 'was', 'were', 'which', 'what', 'when', 'where', 'who', 'how', 'why',
  'and', 'for', 'with', 'from', 'that', 'this', 'these', 'those', 'you', 'your',
  'my', 'our', 'has', 'have', 'had', 'does', 'did', 'can', 'could', 'would',
  'should', 'will', 'just', 'find', 'show', 'open', 'look', 'need', 'want',
  'one', 'two', 'three', 'first', 'second', 'third', 'last', 'list', 'repo',
  'repos', 'repository', 'repositories', 'any', 'all', 'some', 'into', 'over',
  'about', 'thing', 'things', 'called', 'name', 'named', 'please', 'tell'
]);

class SqliteStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.db = null;
    this.snapshot = emptySnapshot();
  }

  open() {
    this.db = new Database(this.filePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(SCHEMA_SQL);
    // Additive schema upgrade: the CREATEs above are idempotent, but rows
    // written before the FTS index existed must be indexed once.
    if (this.getVersion() !== SCHEMA_VERSION) {
      this._rebuildFts();
      this.setVersion(SCHEMA_VERSION);
    }
    return this;
  }

  close() {
    if (this.db) {
      try { this.db.close(); } catch (e) { /* already closed */ }
      this.db = null;
    }
  }

  getVersion() {
    const row = this.db.prepare('SELECT version FROM schema_version WHERE id = 1').get();
    return row ? row.version : null;
  }

  setVersion(version) {
    this.db.prepare(
      `INSERT INTO schema_version (id, version, applied_at) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET version = excluded.version, applied_at = excluded.applied_at`
    ).run(version, new Date().toISOString());
  }

  /** True when the file is virgin: schema created, but no user state yet.
   *  open() stamps the version row on every fresh database, so the version
   *  cannot tell a brand-new file from an initialized-but-empty one; user
   *  state can. Without this, first boot of a legacy JSON-era install never
   *  reaches the one-time import (isEmpty() was always false) and the app
   *  would boot with 0 repos while db.json sat next to it, untouched. */
  isEmpty() {
    const count = (table) => this.db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c;
    return count('repos') === 0 &&
      count('lists') === 0 &&
      count('unstar_history') === 0 &&
      count('settings') === 0;
  }

  /** Read everything back into the legacy in-memory shape (lossless). */
  loadAll() {
    const starredRepos = this.db.prepare('SELECT data_json FROM repos ORDER BY id')
      .all().map(r => JSON.parse(r.data_json));
    const lists = this.db.prepare('SELECT data_json FROM lists ORDER BY rowid')
      .all().map(r => JSON.parse(r.data_json));
    const unstarHistory = this.db.prepare('SELECT data_json FROM unstar_history ORDER BY id')
      .all().map(r => JSON.parse(r.data_json));
    const settings = {};
    for (const row of this.db.prepare('SELECT key, value_json FROM settings').all()) {
      settings[row.key] = JSON.parse(row.value_json);
    }
    const state = {
      starredRepos,
      lists,
      settings,
      unstarHistory,
      dbVersion: this.getVersion() || SCHEMA_VERSION
    };
    this.snapshot = buildSnapshot(state);
    return state;
  }

  /** Replace the entire contents (first boot import, JSON backup restore). */
  importAll(state) {
    const insert = this.db.transaction((s) => {
      this.db.exec('DELETE FROM backup_versions; DELETE FROM repos; DELETE FROM lists; DELETE FROM settings; DELETE FROM unstar_history;');
      this._insertState(s);
      this._rebuildFts();
      this.setVersion(SCHEMA_VERSION);
    });
    insert(state);
    this.snapshot = buildSnapshot(state);
  }

  /** Diff-based persistence: only changed entities are written, in one transaction. */
  save(state) {
    const next = buildSnapshot(state);
    const stats = { repos: 0, reposDeleted: 0, lists: 0, listsDeleted: 0, settings: 0, settingsDeleted: 0, unstar: false };
    const prev = this.snapshot;
    const listMap = this._listNameMap(state);
    const writtenIds = new Set();
    const changedListIds = new Set();

    const run = this.db.transaction(() => {
      // Repos: upsert changed, delete removed (with their backup history rows)
      for (const repo of state.starredRepos || []) {
        const id = String(repo.id);
        if (prev.repos.get(id) !== next.repos.get(id)) {
          this._upsertRepo(repo, listMap);
          writtenIds.add(id);
          stats.repos++;
        }
      }
      for (const id of prev.repos.keys()) {
        if (!next.repos.has(id)) {
          this.db.prepare('DELETE FROM backup_versions WHERE repo_id = ?').run(id);
          this.db.prepare('DELETE FROM repos WHERE id = ?').run(id);
          this.db.prepare('DELETE FROM repos_fts WHERE rowid = ?').run(Number(id));
          stats.reposDeleted++;
        }
      }

      // Lists
      for (const list of state.lists || []) {
        const id = String(list.id);
        if (prev.lists.get(id) !== next.lists.get(id)) {
          this._upsertList(list);
          changedListIds.add(id);
          stats.lists++;
        }
      }
      for (const id of prev.lists.keys()) {
        if (!next.lists.has(id)) {
          this.db.prepare('DELETE FROM lists WHERE id = ?').run(id);
          changedListIds.add(id);
          stats.listsDeleted++;
        }
      }

      // A list rename/removal changes the searchable list names of its member
      // repos - refresh their FTS rows even when the repo itself is unchanged.
      if (changedListIds.size) {
        for (const repo of state.starredRepos || []) {
          const id = String(repo.id);
          if (writtenIds.has(id)) continue;
          if ((repo.listIds || []).some(lid => changedListIds.has(String(lid)))) {
            this._upsertRepo(repo, listMap);
            writtenIds.add(id);
          }
        }
      }

      // Settings: per-key diff
      const settings = state.settings || {};
      for (const key of Object.keys(settings)) {
        if (prev.settings.get(key) !== next.settings.get(key)) {
          this.db.prepare(
            `INSERT INTO settings (key, value_json) VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
          ).run(key, next.settings.get(key));
          stats.settings++;
        }
      }
      for (const key of prev.settings.keys()) {
        if (!next.settings.has(key)) {
          this.db.prepare('DELETE FROM settings WHERE key = ?').run(key);
          stats.settingsDeleted++;
        }
      }

      // Unstar history: small append-only collection - rewrite when changed
      if (prev.unstar !== next.unstar) {
        this.db.exec('DELETE FROM unstar_history');
        const insertUnstar = this.db.prepare(
          'INSERT INTO unstar_history (data_json, repo_id, unstarred_at, unstar_type) VALUES (?, ?, ?, ?)'
        );
        for (const entry of state.unstarHistory || []) {
          insertUnstar.run(JSON.stringify(entry),
            entry && entry.repoId != null ? String(entry.repoId) : null,
            (entry && (entry.unstarred_at || entry.unstarredAt)) || null,
            (entry && entry.unstar_type) || null);
        }
        stats.unstar = true;
      }
    });

    run();
    this.snapshot = next;
    return stats;
  }

  /**
   * Online backup via VACUUM INTO: consistent snapshot, safe while the
   * server keeps writing (unlike the old whole-file copy).
   */
  backupTo(destPath) {
    if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    this.db.exec(`VACUUM INTO '${String(destPath).replace(/'/g, "''")}'`);
    return destPath;
  }

  /** Swap the live DB for a backup file (restore endpoint), then reload state. */
  replaceWithFile(srcPath) {
    this.close();
    fs.copyFileSync(srcPath, this.filePath);
    // Drop stale WAL/SHM sidecars so the copied file is read as-is
    for (const suffix of ['-wal', '-shm']) {
      const sidecar = this.filePath + suffix;
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    }
    this.open();
    return this.loadAll();
  }

  // --- conversational search ---------------------------------------------

  /**
   * Ranked repo search for the AI chat: FTS5 BM25 over name/description/
   * tags/language/list names, with a substring fallback for typo-ish input.
   * Returns compact candidates (the chat prompt does not need full entities).
   */
  searchRepos(query, limit = 20) {
    const tokens = String(query).toLowerCase()
      .split(/[^a-z0-9+#._-]+/)
      .filter(t => t.length >= 2 && !SEARCH_STOPWORDS.has(t))
      .slice(0, 12);
    if (!tokens.length) return [];

    let rows = [];
    const match = tokens.map(t => '"' + t.replace(/"/g, '""') + '"').join(' OR ');
    try {
      rows = this.db.prepare(
        `SELECT f.rowid AS id, bm25(repos_fts) AS rank
           FROM repos_fts f WHERE repos_fts MATCH ? ORDER BY rank LIMIT ?`
      ).all(match, limit * 2);
    } catch (e) { /* malformed match - fall through to LIKE */ }

    if (!rows.length) {
      const likes = tokens.map(() => '(lower(full_name) LIKE ? OR lower(COALESCE(description, \'\')) LIKE ?)').join(' OR ');
      const params = tokens.flatMap(t => [`%${t}%`, `%${t}%`]);
      rows = this.db.prepare(
        `SELECT id, 0 AS rank FROM repos WHERE ${likes} LIMIT ?`
      ).all(...params, limit * 2);
    }

    const listMap = this._listNameMapFromDb();
    const selectRepo = this.db.prepare('SELECT data_json FROM repos WHERE id = ?');
    const results = [];
    for (const row of rows) {
      const repoRow = selectRepo.get(row.id);
      if (!repoRow) continue;
      const repo = JSON.parse(repoRow.data_json);
      results.push({
        id: repo.id,
        full_name: repo.full_name,
        description: repo.description || '',
        language: repo.language || '',
        tags: [...(repo.aiTags || []), ...(repo.userTags || [])],
        list_names: (repo.listIds || []).map(lid => listMap.get(String(lid))).filter(Boolean),
        score: row.rank
      });
    }
    // Modest boost for name matches - description/topic relevance (bm25)
    // still dominates, so "voxel game engine" finds Luanti over repos whose
    // name merely contains "game"
    const nameBoost = r => tokens.reduce((n, t) => n + ((r.full_name || '').toLowerCase().includes(t) ? 1 : 0), 0);
    const combined = r => (r.score || 0) - nameBoost(r) * 1.5;
    results.sort((a, b) => combined(a) - combined(b));
    return results.slice(0, limit);
  }

  // --- chat storage ------------------------------------------------------

  createConversation(id, title) {
    this.db.prepare('INSERT OR IGNORE INTO chat_conversations (id, title, created_at) VALUES (?, ?, ?)')
      .run(id, title || 'Chat', new Date().toISOString());
  }

  listConversations() {
    return this.db.prepare(
      `SELECT c.id, c.title, c.created_at,
              (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id) AS message_count,
              (SELECT MAX(m.created_at) FROM chat_messages m WHERE m.conversation_id = c.id) AS last_message_at
         FROM chat_conversations c
        ORDER BY COALESCE(last_message_at, c.created_at) DESC`
    ).all();
  }

  addMessage(conversationId, role, content, repoIds) {
    this.db.prepare(
      'INSERT INTO chat_messages (conversation_id, role, content, repo_ids_json, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(conversationId, role, content, JSON.stringify(repoIds || null), new Date().toISOString());
  }

  getMessages(conversationId) {
    return this.db.prepare(
      'SELECT id, role, content, repo_ids_json, created_at FROM chat_messages WHERE conversation_id = ? ORDER BY id'
    ).all(conversationId).map(m => ({
      id: m.id,
      role: m.role,
      content: m.content,
      repoIds: JSON.parse(m.repo_ids_json || 'null'),
      createdAt: m.created_at
    }));
  }

  deleteConversation(id) {
    this.db.prepare('DELETE FROM chat_messages WHERE conversation_id = ?').run(id);
    this.db.prepare('DELETE FROM chat_conversations WHERE id = ?').run(id);
  }

  // --- discovery cache & feedback -----------------------------------------

  discoverCacheGet(key) {
    const row = this.db.prepare('SELECT payload_json, fetched_at FROM discover_cache WHERE key = ?').get(key);
    if (!row) return null;
    return { payload: JSON.parse(row.payload_json), fetchedAt: row.fetched_at };
  }

  discoverCacheSet(key, payload) {
    this.db.prepare(
      `INSERT INTO discover_cache (key, payload_json, fetched_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET payload_json = excluded.payload_json, fetched_at = excluded.fetched_at`
    ).run(key, JSON.stringify(payload), new Date().toISOString());
  }

  discoverCacheClear() {
    this.db.prepare('DELETE FROM discover_cache').run();
  }

  /** full_names the user marked "not interested" (hidden from discovery). */
  discoverFeedbackAll() {
    return this.db.prepare('SELECT full_name FROM discover_feedback').all().map(r => r.full_name);
  }

  discoverFeedbackHide(fullName) {
    this.db.prepare(
      `INSERT INTO discover_feedback (full_name, action, created_at) VALUES (?, 'hide', ?)
       ON CONFLICT(full_name) DO UPDATE SET action = 'hide'`
    ).run(fullName, new Date().toISOString());
  }

  discoverFeedbackShow(fullName) {
    this.db.prepare('DELETE FROM discover_feedback WHERE full_name = ?').run(fullName);
  }

  // --- internal writers -------------------------------------------------

  _listNameMap(state) {
    return new Map((state.lists || []).map(l => [String(l.id), l.name || '']));
  }

  _listNameMapFromDb() {
    return new Map(this.db.prepare('SELECT data_json FROM lists').all().map(r => {
      const l = JSON.parse(r.data_json);
      return [String(l.id), l.name || ''];
    }));
  }

  _rebuildFts() {
    this.db.exec('DELETE FROM repos_fts');
    const listMap = this._listNameMapFromDb();
    const insert = this.db.prepare(
      'INSERT INTO repos_fts (rowid, full_name, description, tags, language, list_names) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const row of this.db.prepare('SELECT data_json FROM repos').all()) {
      const repo = JSON.parse(row.data_json);
      this._ftsRow(insert, repo, listMap);
    }
  }

  _ftsRow(insert, repo, listMap) {
    insert.run(
      Number(repo.id),
      repo.full_name || '',
      repo.description || '',
      [...(repo.aiTags || []), ...(repo.userTags || [])].join(' '),
      repo.language || '',
      (repo.listIds || []).map(lid => listMap.get(String(lid)) || '').join(' ')
    );
  }

  _insertState(state) {
    const listMap = this._listNameMap(state);
    for (const repo of state.starredRepos || []) this._upsertRepo(repo, listMap);
    for (const list of state.lists || []) this._upsertList(list);
    const insertSetting = this.db.prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)');
    for (const key of Object.keys(state.settings || {})) {
      insertSetting.run(key, JSON.stringify(state.settings[key]));
    }
    const insertUnstar = this.db.prepare(
      'INSERT INTO unstar_history (data_json, repo_id, unstarred_at, unstar_type) VALUES (?, ?, ?, ?)'
    );
    for (const entry of state.unstarHistory || []) {
      insertUnstar.run(JSON.stringify(entry),
        entry && entry.repoId != null ? String(entry.repoId) : null,
        (entry && (entry.unstarred_at || entry.unstarredAt)) || null,
        (entry && entry.unstar_type) || null);
    }
  }

  _upsertRepo(repo, listMap) {
    const id = String(repo.id);
    this.db.prepare(
      `INSERT INTO repos (id, data_json, full_name, description, language, stargazers_count,
                          forks_count, starred_at, updated_at, ai_tags_json, backup_status, backup_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         data_json = excluded.data_json, full_name = excluded.full_name,
         description = excluded.description, language = excluded.language,
         stargazers_count = excluded.stargazers_count, forks_count = excluded.forks_count,
         starred_at = excluded.starred_at, updated_at = excluded.updated_at,
         ai_tags_json = excluded.ai_tags_json, backup_status = excluded.backup_status,
         backup_count = excluded.backup_count`
    ).run(
      id,
      JSON.stringify(repo),
      repo.full_name || null,
      repo.description || null,
      repo.language || null,
      repo.stargazers_count != null ? repo.stargazers_count : null,
      repo.forks_count != null ? repo.forks_count : null,
      repo.starred_at || null,
      repo.updated_at || null,
      JSON.stringify(repo.aiTags || null),
      (repo.backup && repo.backup.status) || null,
      (repo.backup && repo.backup.backupCount != null) ? repo.backup.backupCount : null
    );

    // Keep the search index in step with the entity row
    this.db.prepare('DELETE FROM repos_fts WHERE rowid = ?').run(Number(repo.id));
    this._ftsRow(
      this.db.prepare('INSERT INTO repos_fts (rowid, full_name, description, tags, language, list_names) VALUES (?, ?, ?, ?, ?, ?)'),
      repo,
      listMap || new Map()
    );

    // Backup history lives in its own table (grows forever, stays out of the hot row)
    this.db.prepare('DELETE FROM backup_versions WHERE repo_id = ?').run(id);
    const versions = (repo.backup && Array.isArray(repo.backup.versions)) ? repo.backup.versions : [];
    const insertVersion = this.db.prepare('INSERT INTO backup_versions (repo_id, idx, data_json) VALUES (?, ?, ?)');
    versions.forEach((version, idx) => insertVersion.run(id, idx, JSON.stringify(version)));
  }

  _upsertList(list) {
    this.db.prepare(
      `INSERT INTO lists (id, data_json, name, repo_count) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         data_json = excluded.data_json, name = excluded.name, repo_count = excluded.repo_count`
    ).run(
      String(list.id),
      JSON.stringify(list),
      list.name || null,
      list.repoCount != null ? list.repoCount : null
    );
  }
}

/**
 * Inspect a backup file (either the new .db format or a legacy .json copy)
 * and report its entity counts - used by the backups list endpoint.
 */
function inspectBackup(filePath) {
  if (/\.json$/i.test(filePath)) {
    const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      repoCount: content.starredRepos ? content.starredRepos.length : 0,
      listCount: content.lists ? content.lists.length : 0
    };
  }
  const db = new Database(filePath, { readonly: true });
  try {
    return {
      repoCount: db.prepare('SELECT COUNT(*) AS c FROM repos').get().c,
      listCount: db.prepare('SELECT COUNT(*) AS c FROM lists').get().c
    };
  } finally {
    db.close();
  }
}

module.exports = { SqliteStore, SCHEMA_VERSION, inspectBackup };
