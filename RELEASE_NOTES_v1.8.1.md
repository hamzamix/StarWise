# StarWise v1.8.1 Release Notes

v1.8.1 is a small patch on top of v1.8.0.

## Fixes
- **Gemini model default:** Google retired `gemini-2.5-flash` for newly issued API keys, so AI tagging / AI-Organize failed with `404 … no longer available to new users`. The default Google Gemini model is now `gemini-flash-latest`. Existing model selections in Settings are untouched.
- Test fixtures that pinned `gemini-2.5-flash` now use the current model.

## Notes
- **No database schema change** (schema stays `v1.8.0`), so upgrading is a straight image pull — your `/data` volume is untouched.
- Docker: `docker pull hamzamix/starwise:1.8.1` (the `:latest` tag also points at 1.8.1).

## Verification
- Backend suites green (migrations, SQLite store, discover; the full-export regression test passes).
- Upgrade simulation from a v1.3.0b-era JSON database (898 repos + 3 lists) to this image: imported with zero data loss, `integrity_check: ok`, rollback copy kept, and no re-import on restart.
