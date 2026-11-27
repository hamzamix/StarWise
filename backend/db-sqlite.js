'use strict';
/**
 * SQLite persistence layer for StarWise (schema v1.5.0).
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
 *
 * `save()` diffs against the snapshot taken at load/import time and writes
 * only changed rows inside one transaction, so the old "rewrite the whole
 * 2 MB JSON file on every change" cost is gone.
 */

const Database = require('better-sqlite3');
const fs = require('fs');

const SCHEMA_VERSION = '1.5.0';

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

  /** True when the file was just created and holds no data yet. */
  isEmpty() {
    const repos = this.db.prepare('SELECT COUNT(*) AS c FROM repos').get().c;
    return repos === 0 && this.getVersion() === null;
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

    const run = this.db.transaction(() => {
      // Repos: upsert changed, delete removed (with their backup history rows)
      for (const repo of state.starredRepos || []) {
        const id = String(repo.id);
        if (prev.repos.get(id) !== next.repos.get(id)) {
          this._upsertRepo(repo);
          stats.repos++;
        }
      }
      for (const id of prev.repos.keys()) {
        if (!next.repos.has(id)) {
          this.db.prepare('DELETE FROM backup_versions WHERE repo_id = ?').run(id);
          this.db.prepare('DELETE FROM repos WHERE id = ?').run(id);
          stats.reposDeleted++;
        }
      }

      // Lists
      for (const list of state.lists || []) {
        const id = String(list.id);
        if (prev.lists.get(id) !== next.lists.get(id)) {
          this._upsertList(list);
          stats.lists++;
        }
      }
      for (const id of prev.lists.keys()) {
        if (!next.lists.has(id)) {
          this.db.prepare('DELETE FROM lists WHERE id = ?').run(id);
          stats.listsDeleted++;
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

  // --- internal writers -------------------------------------------------

  _insertState(state) {
    for (const repo of state.starredRepos || []) this._upsertRepo(repo);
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

  _upsertRepo(repo) {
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
