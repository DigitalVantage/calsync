# Changelog

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
versioning follows [SemVer](https://semver.org/).

## [1.0.0] — 2026-08-04

First public release.

### Added

- Two-way sync built on the `[dvsync1:<key>:<hash>]` marker in the copy's
  description — no database, no state file. The whole state is rebuilt from the
  markers on every pass, so the container can be deleted or moved to another
  host with no consequences.
- Recurring series handling: the source key carries the start date, because a
  whole series shares one `iCalUID`.
- Skipping events that do not block a slot: declined invitations, slots marked
  free, and Google annotations (`workingLocation`, `birthday`).
- Deduplication of meetings both addresses are invited to — a shared `iCalUID`
  and the same start mean the copy is redundant.
- Two copies carrying the same source key collapse to one. Keyed by the marker
  alone, the second would shadow the first in the planner's lookup, and a
  shadowed copy is never considered for deletion — it would survive every later
  pass forever. This happens when two passes race, realistically two containers
  pointed at the same mailbox. The survivor is chosen by id, so racing passes
  agree on which copy stays instead of each deleting the other's.
- The `MAX_DELETES_PER_RUN` guard: holds back deletions on a suspiciously large
  number of orphaned copies or an empty response from the source calendar.
- Retries on 429/5xx honoring `Retry-After`, including Google throttling
  reported as a 403 `rateLimitExceeded`.
- A 30-second deadline on every request, renewed per attempt and covering the
  response body as well as the headers. A stalled connection is retried like any
  other network failure instead of parking the whole pass.
- Access token caching and durable refresh token rotation (`TOKEN_STORE`) —
  without it Microsoft authorization expires after an idle period.
- Google Calendar API v3 and Microsoft Graph adapters with pagination support.
  Copies are created busy and kept that way: `transparency: opaque` and
  `showAs: busy` are restated on every patch, so a copy someone flipped to
  "free" by hand starts blocking the slot again.
- All-day event support on both sides (`SKIP_ALL_DAY=false`).
- `--dry-run` mode, continuous mode handling `SIGTERM`/`SIGINT`, a heartbeat for
  the last pass, and a container healthcheck. An unwritable heartbeat path is
  reported at `warn` level, once per run, naming the consequence: the healthcheck
  has nothing to read and will report the container as unhealthy.
- Exit code `2` when a pass succeeded but the guard held back deletions.
- OAuth bootstrap: `auth:google` (loopback flow with a `state` parameter,
  `AUTH_PORT` to move the callback port) and `auth:ms` (device code flow, which
  stops as soon as a completed sign-in comes back without a refresh token and
  names the missing `offline_access` grant).
- Docker image for Coolify: non-root user, `/app/data` volume for rotated
  tokens, healthcheck. The heartbeat deliberately lives outside that volume
  (`HEARTBEAT_FILE=/tmp/calsync-heartbeat`) — a heartbeat surviving a restart
  would let a fresh container inherit its predecessor's proof of life and report
  healthy before completing a single pass.
- 110 tests on the built-in `node:test`, including an integration test that runs
  the whole flow through a fake of both APIs.
- CI on every push: the suite on Node 20, 22 and 24, a check keeping
  `dependencies` and `devDependencies` empty, and a Docker image build with a
  smoke test.
- `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, issue
  forms, a pull request template and `CODEOWNERS`.

### Security

- The image ships no package manager. Every vulnerability reported against it —
  one critical and six high — came from npm's own bundled dependency tree
  (`tar`, `brace-expansion`, `ip-address`, `undici`), not from Alpine or from
  Node. Nothing here runs a package manager, so npm, corepack and yarn are
  removed and a Trivy scan reports zero. Image size is unchanged, since layers
  are additive, but the files are absent from the running container.
- `auth:google` never prints the raw token response. When Google withholds the
  refresh token it still hands back a usable access token, and that message goes
  to a terminal, a scrollback buffer and any bug report pasted from it.
- Logs carry no tokens, and request URLs are logged without their query strings
  so nothing sensitive leaks through parameters.

### Known limitations

- The marker sits in a field the user can edit, and is trusted in both
  directions. Stripping it from a copy orphans that copy — a replacement is
  created and the leftover starts syncing back — and duplicating a copy in the
  calendar UI hands the duplicate a marker, which the next pass deletes as a
  stray. Both are documented in the README; moving the marker to a field the UI
  cannot reach is on the roadmap in `TODO.md`.
- Nothing outside the sync window is read, so nothing outside it is ever cleaned
  up. Narrowing the window strands the copies beyond the new horizon until it is
  widened again.
- All-day events are supported but skipped by default, and time zones outside
  UTC−12..+12 are not supported for them.

[1.0.0]: https://github.com/DigitalVantage/calsync/releases/tag/v1.0.0
