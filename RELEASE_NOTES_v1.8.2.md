# StarWise v1.8.2 Release Notes

v1.8.2 is a **security and reliability release**. Nothing visible changes in
the UI; what changes is how the app is built, shipped and guarded.

## 🚀 Runtime hardening

- **Non-root container** — `node` now runs as uid 1001 instead of root. The
  entrypoint first migrates ownership of legacy volumes (`/data` and
  `/app/backup`) that older root-running images left behind, so **existing
  installations upgrade without touching their data**.
- **Read-only root filesystem** in the compose files, with `/tmp` as `tmpfs`.
  Everything the app writes to is a volume or tmpfs; the container was verified
  to boot healthy with root-owned volumes.
- **`no-new-privileges`**, a **1 GB memory ceiling** and **1.5 CPU**.
- **Persistent sessions** — a SQLite-backed session store replaces
  express-session's `MemoryStore` (which the library itself warns about):
  sessions now survive restarts instead of logging everyone out on every
  deploy. Cookies are `httpOnly` + `sameSite=lax` + `secure:auto`, and the
  session id is regenerated on login (fixation defence).
- **Security headers** — `helmet` with an explicit CSP that allows GitHub
  avatars and Google Fonts, and deliberately omits `upgrade-insecure-requests`
  so plain-HTTP LAN installs (e.g. `http://192.168.1.30:4053`) keep working.
- **CORS allowlist** — only the dev server and an explicit `FRONTEND_URL` get
  CORS headers; every other origin gets none.
- **Rate limiting** — 300 requests/minute on `/api` per IP.
- **Boot-time image audit** — the app warns loudly at startup if a build ever
  bakes a `.env` or a database into `/app` (the December 2026 incident class).

## 🛡 CI that fails when security regresses

- **`test.yml`** — dependency audit (`npm audit --audit-level=high`) plus five
  test suites on every PR. Live-network AI tests are opt-in
  (`AI_LIVE_TESTS=1`), so CI never fails because a third party is down.
- **`image-scan.yml`** — `scripts/scan-image.sh` inspects the runtime
  filesystem *and* every image layer for `.env`, `db.json`, `*.db` and logs,
  then Trivy fails on CRITICAL/HIGH CVEs with a fix available.
- **`upgrade-chain.yml`** — replays a v1.3.0b-era JSON database through the
  image: every repo/list must survive, `integrity_check` must pass, a rollback
  copy must be kept, and a restart must not import a second time. Runs on
  relevant changes and nightly.
- **`release.yml`** — tagging `v*` now runs the whole test gate, builds
  amd64 + arm64, pushes to Docker Hub with an SBOM, and publishes the GitHub
  release. No more manual retry loops.

## 📦 Dependency and build fixes

- **21 npm vulnerabilities fixed** (2 critical, 15 high), including a Windows
  command-injection in `cross-spawn` and an IP-spoofing issue in `proxy-addr`.
- **`@google/genai` 0.14 → 3.10**, pinned to the `v1beta` API (v3 defaults to
  `v1`, where this app's model names do not resolve).
- **Base image packages are upgraded during the build**, and **npm is removed
  from the runtime image** — it is only needed while building, and its bundled
  dependency tree shipped known HIGH CVEs that no npm release fixes yet.
- **`docker-compose.prod.yml`**: an inline comment was being swallowed into the
  `API_KEY` value, which corrupted the Gemini key. Comments now sit on their
  own line.
- `.dockerignore` / image hygiene unchanged from 1.8.1: no `.env`, databases,
  backup JSON or logs can enter a layer.

## 📦 Upgrading

```bash
docker pull hamzamix/starwise:1.8.2
```

- **No database schema change** (still `v1.8.0`) — your `/data` volume is
  untouched by the pull.
- On first boot the entrypoint migrates volume ownership to uid 1001 if an
  older image left it root-owned, then starts the app unprivileged.
- If you mount `./backup` for backups, keep it: it is written as uid 1001 now.

## ✅ Verification

- CI green on `test`, `image-scan` and `upgrade-chain` for this release.
- Upgrade chain proven locally with a 12-repo legacy fixture: import →
  restart → `integrity_check: ok` → no second import → files owned by 1001.
- Read-only container boots healthy against root-owned volumes.
- All five backend suites pass; `Test 11` (full export) and `Test 13`
  (rate limit + security headers) included.
