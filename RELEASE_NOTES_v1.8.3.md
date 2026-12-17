# StarWise v1.8.3 Release Notes

v1.8.3 is a small patch on top of v1.8.2, fixing two issues found while
testing the published 1.8.2 image in isolation.

## Fixes

- **Boot fails with a read-only filesystem and no backup mount.**
  The v1.8.2 hardening made the container root filesystem read-only, but the
  startup code unconditionally created `/app/backup` and crashed with `EROFS`
  before it ever listened. Backups now resolve their directory at boot: the
  legacy `/app/backup` is used when it is writable (the compose default), and
  when it is not the app falls back to `<data dir>/backup` — always writable in
  Docker because `/data` is a volume. `BACKUP_DIR` overrides both.
- **False-positive "database baked into the image" warning.**
  The boot-time image audit scanned `/app` recursively, so once an automatic
  backup had been written to the mounted backup volume (`*.db`), the next boot
  warned that a database had been baked into the image. The audit now reads
  `/proc/self/mounts` and skips mounted volumes: a backup volume is user data,
  not image content. Files inside the image (`/app/backend`, layers) are still
  checked and still warn.

## Verification

- `test-backup-dir.js` (new) and `test-image-audit.js` extended for mounted
  volumes; all seven backend suites green; CI runs the new suite.
- Published-image runtime checks, amd64 **and** arm64:
  - read-only, **no** backup mount → boots healthy, backups land in `/data/backup`;
  - read-only, backup volume with a `*.db` in it → restarts healthy, no
    security warning, backup preserved;
  - `node` runs as uid 1001 in both cases; legacy 12-repo JSON database
    imports cleanly with `integrity_check: ok`.
- `docker-compose` / `compose.prod.yml` still validate with the hardening
  unchanged (`read_only`, `tmpfs`, `no-new-privileges`, `mem_limit`, `cpus`).

## Upgrading

```bash
docker pull hamzamix/starwise:1.8.3
```

No database schema change; `/data` and `/app/backup` volumes are untouched.
