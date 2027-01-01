# StarWise v1.9.0 Release Notes

v1.9.0 adds an in-app way for users to shape StarWise: a **Discuss** button.

## New

- **Discuss & feedback dialog.** A forum icon in the header (and a
  *Discuss & feedback* entry in the account menu) opens a dialog that links to:
  - **Report a bug** — opens the GitHub bug-report form;
  - **Suggest a feature** — opens the feature-request form;
  - **Browse issues** — the full public tracker.
  It also has **Copy diagnostics** (app version, app URL and browser user
  agent) so reports include context without hunting for it, and a reminder
  not to paste API keys into an issue.
- **GitHub issue forms** — `.github/ISSUE_TEMPLATE/bug_report.yml`,
  `feature_request.yml` and `config.yml`, so any issue opened from the app
  arrives structured (what happened, steps, version, deployment).

## Dependencies

- **`ws` 8.23.3 → 8.23.4** (CVE-2026-162250, high — WebSocket DoS), plus
  `glob`/`minimatch` advisory bumps, so the Trivy and `npm audit` gates stay
  green for the image.

## Notes

- No backend or database changes; schema is unchanged. Existing installs keep
  their data and settings untouched.
- The Discuss links point at `github.com/hamzamix/StarWise` (issues).

## Verification

- Frontend production build clean; production dependency audit 0 vulnerabilities.
- Dialog exercised via headless Chrome against the real backend: opens from the
  header control, all three links resolve to the expected GitHub URLs.
- Backend suites unchanged and green from v1.8.4.

## Upgrading

```bash
docker pull hamzamix/starwise:1.9.0
```
