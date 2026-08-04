# TODO

The single source of truth for tasks in this project.

## Setup (manual steps)

- [x] Google Cloud Console: project + Calendar API enabled
- [ ] OAuth consent screen → **User Type: Internal** (External + Testing =
      refresh token expires after 7 days) — not verified yet, check the console
- [x] Credentials → OAuth client ID of type *Desktop app*
- [x] `npm run auth:google` → `GOOGLE_REFRESH_TOKEN` into `.env`
- [x] Entra ID: App registration, public client flows = Yes
- [x] API permissions → Delegated `Calendars.ReadWrite` + `offline_access`
      (may require tenant administrator consent)
- [x] `npm run auth:ms` → `MS_REFRESH_TOKEN` into `.env`
- [x] `WINDOW_FUTURE_DAYS=14 npm run dry` — review the plan on a narrow window
- [x] `WINDOW_FUTURE_DAYS=14 npm start` — first real pass
- [x] `npm start` on the full window
- [x] Source calendar cleanup: duplicate events removed before the first pass
- [ ] Coolify: deploy with `--env-file` and a volume on `/app/data`
- [ ] After a week: check the logs for `invalid_grant` and `DELETIONS HELD BACK`

## Before making the repository public

- [x] README in English
- [x] Source comments and runtime messages in English
- [x] Tests in English
- [x] CHANGELOG and `.env.example` in English
- [x] `LICENSE` — MIT, without it nobody may legally use the code
- [x] `package.json`: English description, license, author, repository
      (`"private": true` stays — it only blocks `npm publish`, and this is an
      application, not a library)
- [x] Attribution — `Maintainer` section, `SECURITY.md`, MIT held by Digital
      Vantage, repository moved to the `DigitalVantage` organization
- [x] `BUSY_TITLE` stays `Zajete` — changing it would retitle every existing
      copy on the next pass, and the README tagline is Polish anyway
- [ ] Decide whether `TODO.md` belongs in a public repository at all
- [ ] Optional, to match `nextjs-payload-starter`: `CONTRIBUTING.md` and
      `CODE_OF_CONDUCT.md`
- [ ] Flip visibility to public when ready (`gh repo edit --visibility public`)

## Considered later

- [ ] Work out whether `SKIP_ALL_DAY=false` makes sense for vacations — right now
      a vacation on one side would block whole days on the other
- [ ] Metrics or a `/health` endpoint summarizing the last pass, if the
      heartbeat-based healthcheck turns out to be too opaque
- [ ] A notification (mail/webhook) when the guard holds back deletions — today
      that is visible only in the logs and in exit code `2`
- [ ] Support for more than two calendars — the core operates on adapters, so
      nothing technically blocks it
- [ ] Type checking via `tsconfig.json` with `allowJs` + `checkJs` and JSDoc
      annotations — the adapter contract is documentation only today

## Done

- [x] Sync core built on a marker in the description, no database, no state file
- [x] Google Calendar API v3 and Microsoft Graph adapters
- [x] Request retries on API throttling (429/5xx, `Retry-After`, Google 403)
- [x] Access token caching and durable refresh token rotation
- [x] Guard against mass deletion of copies
- [x] All-day event handling on both sides
- [x] Continuous mode with signal handling, heartbeat, container healthcheck
- [x] Docker image for Coolify (non-root, volume for tokens)
- [x] Tests: core, adapters, HTTP, tokens, configuration, integration
- [x] Tests: token store, logger, container healthcheck
