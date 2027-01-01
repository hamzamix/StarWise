# Database Migration System Guide

## Overview

StarWise now has an automatic database migration system that safely handles schema changes. When you update the app, the database automatically upgrades to the new schema on startup without losing any data.

## How It Works

1. **Automatic Detection**: On app startup, the system checks your `db.json` version
2. **Backup Creation**: Before any migration, a timestamped backup is created as `db.json.backup.[timestamp].json`
3. **Schema Upgrade**: Missing fields are added with sensible defaults
4. **Version Update**: Database version is incremented, and the db is saved
5. **Logging**: All migration steps are logged for troubleshooting

## Versions

### v1.9.0 (Current)
- **No schema change** — feature release. Adds the **Discuss & feedback**
  button in the header (and account menu) with links to report a bug, suggest
  a feature or browse GitHub issues, plus structured GitHub issue forms.

### v1.8.4
- **No schema change** — patch release. Cancelling and restarting AI tag
  generation no longer leaves a stale loop running alongside the new one
  (progress overrun like `202 of 187` and duplicate tagging); a new run skips
  repositories the cancelled run already tagged.

### v1.8.3
- **No schema change** — patch release. Fixes boot when the root filesystem is
  read-only and no backup mount is present (backups fall back to
  `<data dir>/backup`), and stops the boot-time image audit from flagging
  databases in mounted volumes (e.g. `/app/backup`).

### v1.8.2
- **No schema change** — security release. The container now runs `node` as an
  unprivileged user (uid 1001) with a first-boot ownership migration for
  volumes created by older root-running images, sessions persist in SQLite
  instead of `MemoryStore`, and the compose files use a read-only root
  filesystem, `no-new-privileges` and a 300 req/min API rate limit. See
  `SECURITY.md`.

### v1.8.1
- **No schema change** — patch release. The default Google Gemini model is now
  `gemini-flash-latest`; Google retired `gemini-2.5-flash` for new API keys, so
  AI tagging no longer fails with `404 … no longer available`.

### v1.8.0
- **No structural schema changes** over v1.7.0 — the schema version is stamped
  `v1.8.0` and the FTS index is rebuilt once on first boot.
- **Changed**: Insights tab redesigned (collection health, lists breakdown,
  top-repos leaderboard, backup stats), compact 4-per-row Home/Lists cards,
  project-name-only card titles with the release badge moved to the top-right.

### v1.7.0
- **Added**: Discover tab - trending GitHub repos + AI-curated picks with
  one-line reasons, based on an interest profile (languages, tags, lists)
  built from your collection. Star straight from the card (adds to your
  collection), "not interested" feedback hides repos from future results,
  results cached 6h with a manual Refresh. Schema: `discover_cache`,
  `discover_feedback` (schema v1.7.0).

### v1.6.0
- **Added**: AI chat - a conversational repository finder (floating button +
  drawer). FTS5 search index over names/descriptions/tags/list names plus the
  configured AI provider answer questions like "which repo was the voxel
  engine one?"; answers carry clickable repo cards. Persistent conversations.
- **Added**: `repos_fts` (kept in sync by the diff-save) and the
  `chat_conversations` / `chat_messages` tables (schema v1.6.0).

### v1.5.0
- **Changed**: the database is now SQLite (`backend/starwise.db`, schema v1.5.0)
  instead of a JSON file - see "SQLite Storage" below
- **Kept**: the legacy `db.json` is imported automatically on first boot and
  preserved as a rollback copy

### v1.4.0
- **Added**: `backup` field to all repos (status, lastBackup, backupCount, etc.)
- **Added**: `dbVersion` field to track schema evolution
- **Ensures**: All lists have proper structure
- **Added** (v1.3.0): unstar history normalization + UI settings defaults
- **Added** (v1.4.0): per-provider model map (`settings.aiModels = { [provider]: model }`)

### v0.x (Old Production Version)
- No backup field
- No version tracking
- No guarantee of list structure

## SQLite Storage (v1.5.0+)

Since v1.5.0 the data lives in `backend/starwise.db` (SQLite) instead of a
JSON file:

- **First boot after upgrading**: if `db.json` exists and no `starwise.db`
  does, the JSON file is imported in one transaction (after running the JSON
  upgrade chain above), verified by entity counts, and renamed to
  `db.json.backup-pre-sqlite-<timestamp>.json`. Nothing is deleted.
- **Rollback**: stop the server, delete `starwise.db*`, rename the rollback
  copy back to `db.json`, start the server - it re-imports.
- **Saves** are write-through and diff-based: only changed rows are written,
  inside one transaction. A crash can no longer truncate the database.
- **DB backups** (`_db_backups/db-auto-*.db`, `db-manual-*.db`) are consistent
  online snapshots (`VACUUM INTO`). Legacy `.json` backups remain downloadable
  and restorable.
- **JSON exports** (the "download backup" endpoint) still exist for humans.

### New schema changes (v1.5.0+)

The JSON migration chain above only runs when importing a legacy `db.json`.
New schema changes are SQL migrations in `backend/db-sqlite.js`: bump
`SCHEMA_VERSION`, add a migration in the store, and extend
`backend/test-db-sqlite.js`.

## Migrations Included

### Migration: v0.x → v1.0
Adds the `backup` object to all repositories:
```javascript
{
  status: 'none',        // 'none', 'in_progress', 'success', 'error'
  lastBackup: null,      // ISO timestamp or null
  backupCount: 0,        // Number of backup versions
  latestBackupPath: null,  // Path to latest backup or null
  versions: []           // Array of backup metadata objects
}
```

### Migration: v1.0 → v1.1
Ensures all lists have required fields:
```javascript
{
  id: 'list-id',         // Unique identifier
  name: 'List Name',     // Display name
  repoCount: 0           // Number of repos in list
}
```

## Safe Update Process for Production

### Before Updating Production:

1. **Export Current Data**
   ```bash
   docker cp starwise_app:/app/backend/db.json ./db.json.backup.prod
   ```

2. **Test Locally**
   - Copy `db.json.backup.prod` to your local `backend/db.json`
   - Start the app with the new version
   - Verify all repos and lists load correctly
   - Check that backup field exists on all repos

3. **Deploy to Production**
   ```bash
   docker pull hamzamix/starwise:latest
   docker-compose up -d
   ```

4. **Monitor**
   ```bash
   docker logs -f starwise_app
   ```
   Look for migration messages:
   - `🔄 Running migration: ...` - Migration in progress
   - `✅ Migration complete:` - Migration succeeded
   - `💾 Database backed up to:` - Backup created

## Files Modified/Created

- **New**: `backend/migrations.js` - Migration system implementation
- **Updated**: `backend/index.js` - Integration of migration runner
- **Unchanged**: `backend/db.json` - Your data (will be auto-upgraded)

## Troubleshooting

### App won't start after update
1. Check logs: `docker logs starwise_app`
2. Look for migration errors
3. Restore from backup if needed:
   ```bash
   docker cp db.json.backup.[timestamp].json starwise_app:/app/backend/db.json
   ```

### Repos missing after migration
1. This shouldn't happen, but check:
   - Backup file created successfully
   - No migration errors in logs
2. If needed, restore from backup:
   ```bash
   cp db.json.backup db.json
   ```

### Database corruption
1. Stop the app: `docker-compose down`
2. Restore from backup: `cp db.json.backup db.json`
3. Restart: `docker-compose up -d`

## Adding New Migrations

When adding new schema changes:

1. **In `backend/migrations.js`**, add a new migration method:
   ```javascript
   migrateV1_1ToV1_2() {
     console.log('🔄 Running migration: v1.1 → v1.2 (Your change)');
     // Your migration logic here
     console.log('✅ Migration complete');
     return true;
   }
   ```

2. **Add to the migration sequence** in `runMigrations()`:
   ```javascript
   // v1.4.0 → v1.5.0 (your change description)
   if (current.major === 1 && current.minor === 4 && current.patch === 0) {
     this.migrateV1_4_0ToV1_5_0();
     current = { major: 1, minor: 5, patch: 0, toString: () => '1.5.0' };
   }
   ```

3. **Update the target version** in `getTargetVersion()`:
   ```javascript
   getTargetVersion() {
     return '1.5.0';
   }
   ```

## Version Format

- Format: `MAJOR.MINOR.PATCH`
- Example: `1.1.0`
- Major: Breaking changes to structure
- Minor: New fields added
- Patch: Bug fixes in migrations

## Backup Retention

Backups are created with timestamp:
- Format: `db.json.backup.2025-11-15T14-30-45-123Z.json`
- Location: Same directory as `db.json`
- Keep old backups for rollback capability

## Support

For issues:
1. Check the logs
2. Verify backups were created
3. Restore from backup if needed
4. Report the issue with logs attached
