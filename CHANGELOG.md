# Changelog

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
versioning follows [SemVer](https://semver.org/).

## [Unreleased]

### Added

- Tests for the token store, the logger, the container healthcheck, request
  deadlines and the busy status restated on patch — 110 in total, up from 68.
- `LICENSE` (MIT) and `SECURITY.md`.

### Fixed

- `auth:ms` now stops as soon as a completed sign-in comes back without a
  refresh token, naming the missing `offline_access` grant. It used to keep
  polling a finished flow for fifteen minutes and then blame the device code
  for expiring.
- Every HTTP request now carries a 30-second deadline, renewed per attempt and
  covering the response body as well as the headers. A stalled connection used
  to park the whole pass on undici's defaults: in continuous mode the loop never
  reached its next iteration, the heartbeat went stale and the container was
  restarted with nothing in the log to explain it. A timeout is now retried like
  any other network failure.
- A patched copy now has its busy status restated (`transparency: opaque` on
  Google, `showAs: busy` on Graph). Both were only ever set at creation, so a
  copy someone flipped to "free" by hand looked untouched while it had quietly
  stopped blocking the slot — the one thing it exists for — and no later pass
  ever put it back.
- Two copies carrying the same source key are no longer invisible to the
  planner. Keyed by marker alone, the second one shadowed the first in the
  lookup map, and a shadowed copy was never considered for deletion — it
  survived every subsequent pass forever. This happens when two passes race,
  realistically two containers pointed at the same mailbox. One copy is kept,
  chosen by id so that racing passes agree instead of each deleting the other's.
- An unwritable `HEARTBEAT_FILE` is now reported at `warn` level, once per run,
  naming the consequence: the container healthcheck has nothing to read and will
  report the container as unhealthy. It used to be logged at `debug`, so with
  the default `LOG_LEVEL=info` a deployment onto a volume the container cannot
  write failed its healthcheck with no explanation anywhere in the logs.

### Security

- `auth:google` no longer prints the raw token response when Google withholds
  the refresh token. That response still carries a usable access token, and the
  message went to a terminal, a scrollback buffer and potentially a pasted bug
  report. It now names the likely cause and how to fix it instead.
- The Docker image no longer ships npm, corepack or yarn. Every vulnerability
  reported against the image — one critical and six high — came from npm's own
  bundled dependency tree (`tar`, `brace-expansion`, `ip-address`, `undici`),
  not from Alpine or Node. Nothing in this image runs a package manager, so they
  are simply gone; a Trivy scan reports zero. Image size is unchanged, since
  layers are additive, but the files are absent from the running container.

### Changed

- **BREAKING** — `BUSY_TITLE` now defaults to `Busy` instead of the Polish
  `Zajete`, so a repository published in English does not ship a Polish default.
  **Existing deployments that relied on the default must set `BUSY_TITLE=Zajete`
  explicitly before the next pass.** Without it the title feeds the content hash,
  so every existing copy comes out stale and gets patched to the new title on the
  first run. Nothing is deleted and the delete guard is not involved — the copies
  keep their source keys, so this is a retitling, not a rebuild.
- The Docker image keeps the heartbeat off the persistent volume
  (`HEARTBEAT_FILE=/tmp/calsync-heartbeat`). A heartbeat that survives a restart
  lets a fresh container inherit its predecessor's proof of life and report
  healthy before completing a single pass. It also decouples the healthcheck
  from whether a mounted volume happens to be writable. `.env.example` no longer
  sets the variable, because `docker run --env-file` would override the image.
- The healthcheck start period dropped from 120s to 30s. The first pass writes
  the heartbeat about a second after start, so the old value only delayed every
  deployment.
- Source comments, runtime messages, tests and documentation translated to
  English ahead of publishing the repository.
- Package metadata now points at the Digital Vantage organization.

## [1.0.0] — 2026-08-04

First working version.

### Added

- Two-way sync built on the `[dvsync1:<key>:<hash>]` marker in the copy's
  description — no database, no state file.
- Recurring series handling: the source key carries the start date, because a
  whole series shares one `iCalUID`.
- Skipping events that do not block a slot: declined invitations, slots marked
  free, and Google annotations (`workingLocation`, `birthday`).
- Deduplication of meetings both addresses are invited to — a shared `iCalUID`
  and the same start mean the copy is redundant.
- The `MAX_DELETES_PER_RUN` guard: holds back deletions on a suspiciously large
  number of orphaned copies or an empty response from the source calendar.
- Retries on 429/5xx honoring `Retry-After`, including Google throttling
  reported as a 403 `rateLimitExceeded`.
- Access token caching and durable refresh token rotation (`TOKEN_STORE`) —
  without it Microsoft authorization expires after an idle period.
- Google Calendar API v3 and Microsoft Graph adapters with pagination support.
- All-day event support on both sides (`SKIP_ALL_DAY=false`).
- `--dry-run` mode, continuous mode handling `SIGTERM`/`SIGINT`, a heartbeat for
  the last pass, and a container healthcheck.
- Exit code `2` when a pass succeeded but the guard held back deletions.
- OAuth bootstrap: `auth:google` (loopback flow with a `state` parameter) and
  `auth:ms` (device code flow).
- Docker image for Coolify: non-root user, `/app/data` volume, healthcheck.
- 68 tests on the built-in `node:test`, including an integration test that runs
  the whole flow through a fake of both APIs.
