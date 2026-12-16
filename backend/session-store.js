/**
 * Persistent session store for express-session, backed by better-sqlite3.
 *
 * Why this exists: express-session defaults to MemoryStore, which the library
 * itself warns about - sessions vanish on every restart and the map grows
 * without bound. For a Docker deployment that means "log out on every deploy".
 *
 * Why not a package: connect-sqlite3 pulls in the `sqlite3` native module, a
 * second Node ABI build to compile in the image for the exact same file format
 * better-sqlite3 already provides. This is ~90 lines over the driver we ship.
 *
 * The store only persists; express-session still owns signing, fixation
 * defence and cookie flags.
 */
const { Store } = require('express-session');
const Database = require('better-sqlite3');

const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // matches cookie.maxAge
const GC_INTERVAL_MS = 60 * 60 * 1000;           // hourly sweep of dead rows

// express-session hands us a Cookie instance: expires is a Date once revived,
// maxAge is the original number of milliseconds.
function expiryOf(session) {
  const cookie = session && session.cookie;
  if (cookie) {
    if (cookie.expires) {
      const t = new Date(cookie.expires).getTime();
      if (!Number.isNaN(t)) return t;
    }
    if (cookie.maxAge) {
      const t = Date.now() + Number(cookie.maxAge);
      if (!Number.isNaN(t)) return t;
    }
  }
  return Date.now() + DEFAULT_TTL_MS;
}

class SqliteSessionStore extends Store {
  constructor(options = {}) {
    super();
    if (!options.path) throw new Error('SqliteSessionStore requires a { path }');

    this.db = new Database(options.path);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid     TEXT PRIMARY KEY,
        data    TEXT NOT NULL,
        expires INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);
    `);

    this._get = this.db.prepare('SELECT data, expires FROM sessions WHERE sid = ?');
    this._set = this.db.prepare('INSERT OR REPLACE INTO sessions (sid, data, expires) VALUES (?, ?, ?)');
    this._destroy = this.db.prepare('DELETE FROM sessions WHERE sid = ?');
    this._touch = this.db.prepare('UPDATE sessions SET expires = ? WHERE sid = ?');
    this._touchData = this.db.prepare('UPDATE sessions SET expires = ?, data = ? WHERE sid = ?');
    this._gc = this.db.prepare('DELETE FROM sessions WHERE expires < ?');

    this.sweep();
    this._timer = setInterval(() => this.sweep(), GC_INTERVAL_MS);
    if (this._timer.unref) this._timer.unref(); // never hold the process open
  }

  /** Drop expired rows; called at boot and hourly. */
  sweep() {
    try {
      this._gc.run(Date.now());
    } catch (error) {
      console.error('[sessions] sweep failed:', error.message);
    }
  }

  get(sid, cb) {
    try {
      const row = this._get.get(sid);
      if (!row) return cb();
      if (row.expires < Date.now()) {
        this._destroy.run(sid);
        return cb();
      }
      cb(null, JSON.parse(row.data));
    } catch (error) {
      cb(error);
    }
  }

  set(sid, session, cb) {
    try {
      this._set.run(sid, JSON.stringify(session), expiryOf(session));
      if (cb) cb();
    } catch (error) {
      if (cb) cb(error);
      else throw error;
    }
  }

  destroy(sid, cb) {
    try {
      this._destroy.run(sid);
      if (cb) cb();
    } catch (error) {
      if (cb) cb(error);
      else throw error;
    }
  }

  touch(sid, session, cb) {
    try {
      const expires = expiryOf(session);
      if (session && session.cookie) {
        // Keep the serialised cookie in step with the column we enforce on
        // read, so a later get() revives a session whose expiry is the real one.
        session.cookie.expires = new Date(expires);
        this._touchData.run(expires, JSON.stringify(session), sid);
      } else {
        this._touch.run(expires, sid);
      }
      if (cb) cb();
    } catch (error) {
      if (cb) cb(error);
      else throw error;
    }
  }

  /** Test/shutdown helper: close the handle and stop the sweep timer. */
  close() {
    clearInterval(this._timer);
    try { this.db.close(); } catch (error) { /* already closed */ }
  }
}

module.exports = { SqliteSessionStore, expiryOf };
