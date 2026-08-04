# TODO

The single source of truth for tasks in this project.

## Deployment

- [ ] Verify the OAuth consent screen is **User Type: Internal**. It has never
      been confirmed, and an `External` app in *Testing* gets refresh tokens that
      expire after 7 days — the sync would then break weekly with `invalid_grant`
- [x] Coolify: deployed with a writable volume on `/app/data`. Three attempts
      rolled back first, because the mount was owned by root while the container
      runs as UID 1000 — `EACCES` on both the token store and the heartbeat, so
      the healthcheck had nothing to read. Fixed by making the mount writable by
      UID 1000; the steady state is now zero operations every 5 minutes
- [ ] **Before deploying the next build**: add `BUSY_TITLE=Zajete` to the Coolify
      environment. The default changed to `Busy`, and our deployment relied on
      the default — without the override the first pass retitles every existing
      copy on both calendars
- [ ] Due 2026-08-11 (one week after the first live pass): check the logs for
      `invalid_grant` and `DELETIONS HELD BACK`

- [x] Removed the `HEARTBEAT_FILE` variable from the Coolify configuration. It
      had been copied from `.env.example` and overrode the image default, which
      kept the heartbeat on the persistent volume
- [x] Base image vulnerabilities: all seven (1 critical, 6 high) lived in npm's
      own bundled dependencies — `tar`, `brace-expansion`, `ip-address`,
      `undici` — not in Alpine or in Node. Since nothing here runs a package
      manager, they are removed from the image; a Trivy scan now reports zero.
      Pinning a digest turned out to be unnecessary: the newest `node:24-alpine`
      carried exactly the same findings

## Publication

- [x] Pre-publication audit: corrected two false claims in the README (copies
      outside the window are never cleaned up rather than deleted as orphans;
      only typed settings reject a trailing `--env-file` comment), documented the
      edit/duplicate hazard around the marker, corrected the test count, and
      finished the English pass in the test fixtures
- [x] CI on every push: tests on Node 20, 22 and 24, a guard on the
      zero-dependency rule, and a Docker image build with a smoke test
- [x] Contributor rules: issue forms, a pull request template and `CODEOWNERS`
- [x] Settled the release version: everything folded into a single `1.0.0`,
      tagged `v1.0.0`, since that version was never tagged nor published and the
      repository has never been public — there is no earlier public release for
      the `BUSY_TITLE` change to break. The changelog now describes the shipped
      state rather than a delta from a version nobody ever saw. Our own
      deployment still needs the `BUSY_TITLE=Zajete` override above
- [ ] Push `main` and the `v1.0.0` tag (`git push origin main --follow-tags`),
      then confirm all five CI jobs pass on their first run
- [ ] Set the repository description and topics on GitHub — both are empty
- [ ] Flip visibility to public (`gh repo edit --visibility public`)
- [ ] Protect `main` — confirmed blocked while the repository is private: both
      the branch-protection and the rulesets API answer `403 Upgrade to GitHub
      Pro or make this repository public`. Run straight after the flip:

      ```bash
      gh api -X PUT repos/DigitalVantage/calsync/branches/main/protection \
        --input .github/branch-protection.json
      ```

      The payload lives in `.github/branch-protection.json` so the rules are
      reviewable and reproducible instead of living in a browser tab. It is kept
      free of comment keys because the file is posted to the API verbatim.

      Admins keep direct push (`enforce_admins: false`) so a solo maintainer is
      not locked out — requiring a review with one maintainer means nobody can
      ever merge. Outside contributors open PRs from forks and hit the required
      checks either way. The `contexts` entries must match the job names in
      `.github/workflows/ci.yml` exactly; renaming a job there without renaming
      it here silently stops gating merges. Verify with:

      ```bash
      gh api repos/DigitalVantage/calsync/branches/main/protection \
        --jq '{checks: .required_status_checks.contexts, linear: .required_linear_history.enabled,
               force: .allow_force_pushes.enabled, delete: .allow_deletions.enabled}'
      ```

## Considered later

- [ ] Move the marker out of the description into a field the calendar UI cannot
      reach: Google `extendedProperties.private` (queryable with
      `privateExtendedProperty`) and Graph `singleValueExtendedProperties`. Today
      the marker sits in a user-editable field and is trusted in both directions,
      so stripping it orphans the copy — a replacement is created and the
      leftover starts syncing back — while duplicating a copy in the UI hands the
      duplicate a marker and the next pass deletes it as a stray. Both are
      documented in the README, neither is prevented. This bumps the marker
      version (`dvsync1` → `dvsync2`), so it needs the migration path described
      in CONTRIBUTING.md: read both locations for a release, write only the new
      one, then drop the fallback
- [ ] Work out whether `SKIP_ALL_DAY=false` makes sense for vacations — right now
      a vacation on one side would block whole days on the other
- [ ] Metrics or a `/health` endpoint summarizing the last pass, if the
      heartbeat-based healthcheck turns out to be too opaque
- [ ] A notification (mail/webhook) when the guard holds back deletions — today
      that is visible only in the logs and in exit code `2`
- [ ] Support for more than two calendars — the core operates on adapters, so
      nothing technically blocks it
- [ ] Type checking via `tsconfig.json` with `allowJs` + `checkJs` and JSDoc
      annotations. The adapter contract and the normalized event shape are
      documented in a comment at the top of `src/sync.js` and enforced by
      nothing — that is exactly where types would pay for themselves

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
- [x] Tests: token store, logger, container healthcheck, request deadlines — 110
      in total
- [x] First end-to-end run: OAuth bootstrap on both providers, dry run on a
      narrow window, live pass, and orphan cleanup verified against both APIs
- [x] English pass across source comments, runtime messages, tests and docs
- [x] `LICENSE` (MIT), `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`
- [x] Repository and package metadata under the `DigitalVantage` organization
- [x] Decisions on record: `BUSY_TITLE` now defaults to `Busy`, because an
      English-language repository shipping a Polish default is the most visible
      trace of this having been an internal tool. The earlier decision to keep
      `Zajete` was reversed once it was clear the cost falls on our own
      deployment alone — one retitling pass, no deletions — and not on anyone
      adopting the project; `TODO.md` stays in the open, because nothing in it
      is sensitive
