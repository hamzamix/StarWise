# StarWise v1.8.4 Release Notes

v1.8.4 is a small patch on v1.8.3, fixing a concurrency bug in the background
AI tag generation.

## Fix

- **Cancel then restart no longer leaves two tag-generation loops running.**
  Cancelling marked the loop as stopped while it was still awaiting an AI
  call. Clicking *"Cancelled – Click to Restart"* started a fresh run, and the
  old loop then kept processing its remaining repositories — incrementing the
  new run's counter. That is how the log reached `(202 of 187)`: 187 repos in
  the new run plus 15 still-pending from the cancelled one, with some repos
  appearing twice (`romainsimon/uisfx`, `block/buzz`, `keithagroves/codeswim`, …).
  Each run now has an identity: once cancelled or superseded, a stale loop
  stops at its next checkpoint without touching the new run's progress or
  tagging any more repositories. The start endpoint also refuses to begin
  while a previous run is still active.
- **No full re-tagging.** The candidate filter is unchanged (repositories that
  are not tagged yet, or have four or fewer tags). A fresh run skips anything
  the cancelled run already tagged — in the test below, the repo tagged
  before cancel was not tagged again, and only the one AI call that was
  already in flight when cancel was pressed was retried.

## Verification

- Regression simulation (12-repo fixture, start → cancel while the AI call is
  in flight → start immediately): the second run completed at `11/11`
  (12 minus the repo already tagged), progress never exceeded total, and AI
  calls were `candidates + 1` (only the in-flight call retried).
- All seven backend suites green (migrations, SQLite store, discovery,
  sessions, image audit, backup directory, API endpoints).

## Upgrading

```bash
docker pull hamzamix/starwise:1.8.4
```

No database schema change (still `v1.8.0`); `/data` and `/app/backup` are
untouched.
