**Migration Issue — StarWise (automatic DB migrations failing on image upgrade)**

Summary
-------
- **Symptom:** After building and deploying a newer image the new migration-based features do not work; the database does not appear migrated and some migration runner scripts cannot be found at container startup.
- **Context:** The project runs a Node.js backend with a `db.json` file stored under `backend/`. During debugging helper scripts and a migration runner were added so image-startup would run migrations. The app is deployed via Docker Compose with a named volume `starwise_db` mounted at `/app/backend`.

Observed Symptoms and Errors
----------------------------
- Error seen in logs: `Error: Cannot find module '/app/backend/run-migrations.js'` — the image CMD attempted to execute a runner that was not present inside the mounted backend directory.
- Runtime error during developer testing: `Assignment to constant variable` — caused by in-place mutation of an immutable parsed-version object inside `backend/migrations.js`.
- Ephemeral helper container present: `alpine:latest` was seen/pulled — used to seed/populate the volume during tests.

Root Cause Analysis
-------------------
- Docker mount shadowing: The image baked files that the startup CMD expected were being hidden by mounting the host directory or a named volume at `/app/backend`. If a mount is present at `/app/backend` the image's `/app/backend/*` files are not visible, which caused "module not found" for any runner placed under `/app/backend` in the image.
- Migration code location: The migration runner was originally placed under `/app/backend/run-migrations.js` and the `Dockerfile` tried to copy it into the image — this doesn't help when `/app/backend` is a runtime mount.
- Mutable/immutable bug: Version parsing created constant objects which later code attempted to mutate, producing the `Assignment to constant variable` error.

Files Involved
--------------
- `backend/migrations.js` — main migration orchestration and migration steps.
- `backend/index.js` — backend startup, loads DB and calls migration runner (was modified during debugging).
- `run-migrations-entry.js` (temporary) — root-level entry runner that required `/app/migrations.js` (copied outside the mounted dir) to avoid mount-shadowing.
- `backend/run-migrations.js` (temporary) — backend-level runner used during tests.
- `Dockerfile` — adjusted to copy migration helper outside the mount and to include a root-level entry script in some iterations.
- `docker-compose.yml` — mounts `starwise_db:/app/backend` and `./backup:/app/backup`.

Reproduction Steps (minimal)
---------------------------
1. Start a fresh container using the upstream `:latest` image (or simulate by using a production-like image):

```powershell
docker-compose up -d --force-recreate
```

2. Add data via the UI (create lists, star repos, etc.).

3. Build a local image that includes migrations code (from workspace):

```powershell
docker-compose build --no-cache
docker-compose up -d --force-recreate
```

4. Inspect container logs and the DB inside the container:

```powershell
# show logs
docker-compose logs -f
# inspect db.json
docker exec -it starwise_app node -e "const fs=require('fs'); const j=JSON.parse(fs.readFileSync('/app/backend/db.json','utf8')); console.log('dbVersion:', j.dbVersion||'undefined'); console.log('lists:', (j.lists||[]).map(l=>l.id));"
```

Key Log Examples
----------------
- "Error: Cannot find module '/app/backend/run-migrations.js'"
- "Assignment to constant variable"
- Migration successful messages seen after fixes:
  - "Database backed up to: /app/backend/db.json.backup.*"
  - "All migrations completed successfully. Database updated to v1.1.9"

What I Tried (summary)
----------------------
- Created a root-level runner `run-migrations-entry.js` and copied `migrations.js` to `/app/migrations.js` at image build time so the migration runner could be executed outside the mounted `/app/backend` (this avoids mount-shadowing).
- Fixed mutation errors in `backend/migrations.js` by ensuring parsed-version objects are mutable and avoiding reassignment of consts.
- Used an ephemeral `alpine` container to seed the `starwise_db` named volume from `./backup` during testing.

Recommended Fixes / Tasks for the next AI to attempt
--------------------------------------------------
The following is an ordered list of things to try. Each item is written as a small task the AI can execute and verify.

1. Make migrations available outside mounted directories
   - Ensure the image contains a migration entry at a path not covered by runtime mounts, e.g., `/app/run-migrations.js` and `/app/migrations.js`.
   - In `Dockerfile` copy `backend/migrations.js` to `/app/migrations.js` (or create a dedicated `migrations/` folder outside `backend`) and create a root entry that requires it.
   - Ensure the image CMD runs the root-level migration entry before starting the backend server process.

2. Fix immutable object mutation errors
   - In `backend/migrations.js` inspect the version parsing logic and ensure the parsed result is a plain mutable object (avoid `const` objects that are mutated later). Replace patterns like `const ver = Object.freeze(...)` or accidental reassignments.
   - Add unit-style assertions (lightweight) to detect illegal mutation attempts during local runs (e.g., small test invocation in `backend/test-migration.js`).

3. Add robust location checks and fallbacks
   - Before requiring `'/app/backend/run-migrations.js'`, check whether the file exists and if not, fall back to `'/app/migrations.js'`.
   - Emit clear log messages with full paths when choosing which migration module to load.

4. Preserve migration code across mounts
   - Option A: Mount only the single database file (host path `./backend/db.json:/app/backend/db.json`) rather than the full `./backend` directory to avoid hiding image files.
   - Option B: Use named volume `starwise_db:/app/backend` but ensure the image exports `migrations.js` at a path outside `/app/backend` before the mount is populated.

5. Add safe startup behavior
   - Always backup `db.json` to `db.json.backup.<timestamp>` before attempting migrations.
   - If migrations fail, do not overwrite the original DB; instead leave backups and exit with an explicit error code so orchestrators can detect the failure.

6. Provide clear verification steps for CI or local testing (see next section).

Verification Commands and Expected Output
----------------------------------------
- Show runner file presence inside built image (without running):

```powershell
# build image
docker build -t starwise-testing .

# run a container to list root files
docker run --rm starwise-testing ls -la /app | sed -n '1,200p'
```

Expected: `/app/migrations.js` and `/app/run-migrations.js` exist in the image and are readable.

- Start compose and check logs for the entry-runner messages:

```powershell
docker-compose up -d --force-recreate
docker-compose logs -f --tail=200
```

Expected logs: "Entry migration runner finished" followed by backend startup logs. No "Cannot find module '/app/backend/run-migrations.js'" errors.

- Confirm DB version after migration:

```powershell
docker exec starwise_app node -e "const fs=require('fs'); const j=JSON.parse(fs.readFileSync('/app/backend/db.json','utf8')); console.log('dbVersion:', j.dbVersion||'undefined');"
```

Expected: `dbVersion` is the target version (example: `1.1.9`) and user-added lists remain present.

Additional Notes and Hints
-------------------------
- Mounting behavior: when you mount a host directory or a named volume into a container path, the content baked into the image under that path is hidden. Place migration code outside mounted paths, or avoid mounting the entire backend directory.
- Backup is essential: ensure each migration run creates timestamped backups in `backend/` or `./backup` before mutating the DB.
- Push process: if you plan to tag and push an image to Docker Hub, ensure the migration entry exists in the pushed image so production starts will run migrations automatically.

Suggested first steps the other AI can try
-----------------------------------------
1. Inspect `backend/migrations.js` for `const` version objects and fix them to be mutable. Run a small `node backend/test-migration.js` local check.
2. Edit `Dockerfile` to copy `backend/migrations.js` to `/app/migrations.js` and add `COPY run-migrations-entry.js /app/run-migrations.js` (or create equivalent), then rebuild and run.
3. Modify `docker-compose.yml` to mount only `db.json` rather than the whole `backend` folder while testing, to verify the image-baked files are used.

If you want, I can also produce a small checklist or a minimal patch PR that implements the root-level runner + `Dockerfile` changes. Tell me which approach you prefer and I will prepare the patch.

---
Report generated: 2025-11-30