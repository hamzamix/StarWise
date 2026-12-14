# StarWise v1.8.0 Release Notes

Welcome to StarWise v1.8.0! This is the largest release since v1.3.0 — it lands everything that shipped in v1.4.0 through v1.7.0 (previously documented only in code) together with a redesigned Insights tab and a cleaner, denser Home page. The release also migrates the database from JSON to SQLite automatically on first boot, with **no data loss**.

## 🚀 Key New Features

### 📊 Redesigned Insights Tab (v1.8.0)
The Insights tab is now stats-first and theme-aware (dark/light colors throughout, no new dependencies, no schema bump):
- **Collection Health:** at-a-glance status of your stars — tagged vs untagged, AI tag coverage, and lists breakdown.
- **Lists Breakdown:** how your repositories are distributed across your lists.
- **Top Repos Leaderboard:** your most-starred repositories at a glance.
- **Backup Stats:** visibility into your backup coverage.
- Rounding polish (`<1%` shows correctly) and an instant area chart.

### 🏠 Compact Home & Lists Cards (v1.8.0)
- **4 cards per row** on wide screens (up from 3) with tighter gaps — more of your collection per screen.
- **Slimmer card:** 32px avatar, single-line title, 2-line description, and one compact meta line (language · stars · updated · forks).
- **Removed dead space:** the duplicated "Your Tags" block is gone; the footer is now plain icon buttons; the tag input is a small dense box (Enter adds a tag — the separate Add button is gone).
- **Project name only:** the card title shows the project name (e.g. `StarWise` instead of `hamzamix/StarWise`); hover the title to see the full `owner/repo`.
- **Release version badge:** the latest release version now sits as a small badge in the card's **top-right corner**, out of the meta line.
- Clearer AI-tag batch logging: the console now says *"N repos to process (untagged or thin tag sets)"* instead of the misleading "untagged".

### 🧭 Discover Tab (v1.7.0)
- Trending GitHub repos + AI-curated picks with one-line reasons, built from an interest profile derived from your collection (languages, tags, lists).
- Star straight from the card, "not interested" feedback hides repos from future results, results cached 6h with manual Refresh.

### 💬 AI Chat (v1.6.0)
- Conversational repository finder (floating button + drawer): FTS5 search over names/descriptions/tags/list names plus your configured AI provider answer questions like *"which repo was the voxel engine one?"* — answers carry clickable repo cards, conversations persist.

### 🗄 SQLite Database (v1.5.0)
- The database is now **SQLite** (`better-sqlite3`) with write-through persistence instead of a JSON file.
- Your legacy `db.json` is imported automatically on first boot and preserved as a rollback copy — **no data loss**.

### 🤖 AI Provider Overhaul (v1.4.0)
- Real, per-provider model lists with a per-provider model map.
- New providers: **OpenCode CLI**, **DeepSeek**, **Xiaomi MiMo**, **LM Studio** (local OpenAI-compatible server).
- Gemini model picker now lists only text LLMs (no image/TTS/speech models).
- `backup` field added to all repos (status, lastBackup, backupCount, …).

## 🔒 Security Notice (2026-12-14)

**Every public image older than v1.8.0 has been removed from Docker Hub.** The images `1.0.2`, `1.1.0`, `1.1.9test`, `1.1.9test2`, `1.2.0`, and `1.3.0b` contained a `.env` file with real credentials in their layers (and the four oldest also contained a `db.json` with real starred-repo/list data). Tags alone do not recall pulled layers, so **treat these credentials as exposed and rotate them**:

- `GITHUB_CLIENT_SECRET` — regenerate the GitHub OAuth app secret (GitHub → Settings → Developer settings → OAuth Apps).
- `API_KEY` — this is the **Google Gemini** key, not an internal key; rotate it in Google AI Studio / Google Cloud.
- `OPENROUTER_API_KEY` — delete and recreate the key in the OpenRouter dashboard.
- `NVIDIA_API_KEY` — regenerate it on build.nvidia.com.
- `SESSION_SECRET` — replace with a fresh random value (invalidates existing sessions).

The v1.8.0 images contain **no** `.env`, database, backup JSON, or log files; this release also hardens `.dockerignore` so nested `*.log`/`*.out` files can never be baked into image layers again. If you pulled an older tag, delete the local image and upgrade to `1.8.0` (your `/data` volume is safe and migrated automatically).

## 🛠 Fixes & Optimizations
- **First-boot legacy import (data safety):** a brand-new SQLite file was never recognized as empty (the schema version is stamped on open), so a JSON-era Docker install could boot with **0 repos while `db.json` sat untouched next to it**. Emptiness is now keyed off user state, and the one-time `db.json` → SQLite import always fires on first boot. Regression test added (`Test 0` in `test-db-sqlite.js`). Found and fixed during the v1.8.0 Docker upgrade-chain test.
- **Docker build context:** `backend/starwise-snapshot.db` (and any other `backend/*.db`) is now excluded via `.dockerignore` — previously it could be baked into published image layers. The same pass excludes nested `*.log`/`*.out` files (a `backend/smoke.out.log` with local paths had slipped into the v1.8.0 image).
- **Full export / backup download:** `GET /api/export` streamed `db.json` off disk, but under SQLite (v1.5.0+) the data lives in `starwise.db` and `db.json` only exists as the one-time legacy import source — so the UI's "Full Export (.json)" button failed with 404/500 in the published image and in source runs alike. The endpoint now serializes the live database (correct for both storage backends), with a regression test (`Test 11` in `test-api-endpoints.js`). Found during the v1.8.0 Docker upgrade-chain review.
- **Backup filename hardening:** backup download/restore/delete endpoints now reduce the `:filename` param with `path.basename()`, closing a possible path traversal via URL-encoded `%2F`.
- **LM Studio:** fixed tagging failures on thinking models (empty JSON responses).
- **AI-Organize / DeepSeek:** fixed thinking-budget handling, AI-Organize bugs, and chat prompt/retrieval bugs.
- **Frontend performance:** tag lists render on demand, Settings opens instantly, repo cards are memoized.
- **Docker:** fixed the native-binding SIGSEGV — `better-sqlite3` 13.x requires Node ≥ 22 (production image now builds the binding from source with a mandatory smoke test).
- **Insights:** `<1%` tag coverage now rounds correctly instead of showing `0%`.

## 📦 Upgrading
- **Docker:** `docker pull hamzamix/starwise:1.8.0` (the `:latest` tag now also points at 1.8.0). Your data volume (`/data`) is untouched by the pull; on first boot the app migrates `db.json` → `starwise.db` automatically and keeps the original as a rollback copy.
- **Local:** `npm install && npm run build`, then restart the backend — the SQLite migration runs on first boot.
- **Schema:** recorded as `v1.8.0` (FTS index rebuilt once on first boot; no structural schema changes over v1.7.0).

## ✅ Verification
- Backend suites green: migrations, SQLite store, discover, API endpoints (including the analytics summary suite).
- Image contents audited: no `.env`, `db.json`, `*.db`, or `*.log` files in the published `1.8.0` layers; the legacy tags `1.0.2`–`1.3.0b` and their manifests were deleted from Docker Hub.
- Frontend production build clean.
- Docker upgrade chain tested end-to-end (`:latest` → `:1.3.0b` → `:1.8.0`) with canary data surviving every hop and an `integrity_check` passing on the final database.
