# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities **privately** through
[GitHub Security Advisories](https://github.com/hamzamix/StarWise/security/advisories/new)
rather than a public issue. You should get an acknowledgement within a few
days. If that is not working for you, open a minimal issue asking for a
private contact channel and nothing else.

## Supported versions

| Version | Supported |
|---------|-----------|
| 1.8.x   | ✅        |
| < 1.8.0 | ❌ removed from Docker Hub (see below) |

## What happened in December 2026 (and the fix)

The public images published before v1.8.0 were built from a working directory
that contained a real `.env`. Because the build context was not filtered, a
**live `.env` shipped inside the image layers** of `1.0.2`, `1.1.0`,
`1.1.9test`, `1.1.9test2`, `1.2.0` and `1.3.0b` — and the four oldest also
carried a `db.json` with real starred-repository data. Deleting the tags was
not enough: anyone who had already pulled a copy could still read those layers.

What we did, in order:

1. **Purged the images** — tags *and* manifests were deleted from Docker Hub,
   so the old digests no longer resolve (verified: `docker manifest inspect`
   fails for every one of them).
2. **Rotated everything they contained** — GitHub OAuth client secret,
   OpenRouter key, NVIDIA key, Gemini key and `SESSION_SECRET`.
3. **Blocked the class of bug** — `scripts/scan-image.sh` now fails a build if
   any layer contains `.env`, `db.json`, `*.db` or logs, and CI runs it on
   every relevant change.

**If you pulled any image older than 1.8.0, treat the credentials it shipped as
exposed and rotate them**, then delete the local image:

```bash
docker rmi hamzamix/starwise:1.0.2 hamzamix/starwise:1.1.0 \
           hamzamix/starwise:1.1.9test hamzamix/starwise:1.1.9test2 \
           hamzamix/starwise:1.2.0 hamzamix/starwise:1.3.0b 2>/dev/null
```

## Rotating credentials (checklist)

Run this after any exposure, and whenever a contributor or CI secret is
compromised. `backend/.env` is the source of truth for a Docker deployment
(the compose file loads it); your other server has its own copy.

| Key | Where to rotate | Notes |
|-----|-----------------|-------|
| `GITHUB_CLIENT_SECRET` | [GitHub → Settings → Developer settings → OAuth Apps](https://github.com/settings/developers) | Generating a new secret invalidates the old one immediately; delete the old row afterwards. |
| `API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey) | This is the **Gemini** key despite the generic name. The key must live in a Cloud project with the Gemini API enabled, or calls fail with `403 Permission denied on the service`. |
| `OPENROUTER_API_KEY` | [OpenRouter → Keys](https://openrouter.ai/settings/keys) | Delete the old key, create a new one. |
| `NVIDIA_API_KEY` | [build.nvidia.com](https://build.nvidia.com) | Regenerate under your account. |
| `SESSION_SECRET` | any host | `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` — every existing session is invalidated. |
| Docker Hub token | [Docker Hub → Account settings → Access tokens](https://hub.docker.com/settings/security) | Used by `.github/workflows/release.yml` via the `DOCKERHUB_TOKEN` secret. Scope it to this repository only. |
| GitHub token used for pushes | [GitHub → Settings → Developer settings → Tokens](https://github.com/settings/tokens) | Never paste tokens into chat; use a secret store. |

After rotating, restart the backend — the values are read once at boot.

## Defences now in place

Automated (they fail CI, so they cannot be forgotten):

- **Secret/data leak gate** — `scripts/scan-image.sh` inspects the runtime
  filesystem *and* every image layer for `.env`, `db.json`, `*.db`, logs.
- **CVE scan** — Trivy fails the build on CRITICAL/HIGH vulnerabilities with a
  fix available. Base packages are upgraded during the image build and npm is
  removed from the runtime image entirely (it is only needed while building).
- **Dependency audit** — `npm audit --audit-level=high` on every PR.
- **Auth coverage** — Test 12 asserts that every mutating/export/backup route
  returns 401 without a session, so dropping an `ensureAuth` turns CI red.
- **Upgrade-chain data-loss gate** — a legacy JSON database is imported,
  restarted and integrity-checked on every relevant change (and nightly).
- **Boot-time image audit** — the app warns loudly at startup if a build ever
  baked a `.env` or database into `/app`.

In the application:

- **Non-root container** — `node` runs as uid 1001; the entrypoint migrates a
  legacy root-owned `/data` volume first, so upgrades keep working.
- **Persistent sessions** — SQLite-backed store instead of `MemoryStore`
  (sessions survive restarts), `httpOnly` + `sameSite=lax` + `secure:auto`
  cookies, and session regeneration on login (fixation defence).
- **CSP and security headers** — `helmet` with a policy that allows GitHub
  avatars and Google Fonts but forbids inline scripts; deliberately *no*
  `upgrade-insecure-requests`, because the app is commonly served over plain
  HTTP on a LAN.
- **CORS allowlist** — only the dev server and an explicit `FRONTEND_URL`
  receive CORS headers; every other origin gets none.
- **Rate limiting** — 300 requests/minute on `/api` per IP.
- **Path hardening** — backup download/restore/delete filenames are reduced
  with `path.basename()` (closes `%2F` traversal).

## Accepted risks

- **5 moderate advisories in `archiver` v7** — fixed only by the breaking
  `archiver` v8. They affect zipping attacker-supplied paths, which this app
  never does (it archives its own backup files). Revisit when v8 is out.
- **2 advisories in `vite`/`esbuild`** — development-server only. The shipped
  image serves a prebuilt bundle; production dependencies are audited
  separately with `--omit=dev` and are clean.
