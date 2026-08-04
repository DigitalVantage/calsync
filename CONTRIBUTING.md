# Contributing

Thanks for your interest in `calsync`. This document explains how to run it
locally, what we expect from contributions, and the conventions used here.

## Code of conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Be excellent to each other.
Maintainers may close issues and PRs at their discretion.

## Quick start (development)

```bash
git clone https://github.com/DigitalVantage/calsync.git
cd calsync
cp .env.example .env
# fill in the OAuth credentials, then:
npm run auth:google        # -> GOOGLE_REFRESH_TOKEN
npm run auth:ms            # -> MS_REFRESH_TOKEN

set -a; source .env; set +a
WINDOW_FUTURE_DAYS=14 npm run dry
```

**Requirements**: Node.js ≥ 20. That is the whole list — there is no install
step, no build step and no test runner to set up.

Full provider setup lives in the [README](README.md).

## Working against real calendars

There is no test account bundled with the project, so development happens
against calendars someone actually uses. Two rules make that safe:

- **Always start with `npm run dry` and a narrow `WINDOW_FUTURE_DAYS`.** The dry
  run prints every create, update and delete it would perform without touching
  either side.
- **Leave `MAX_DELETES_PER_RUN` alone.** It is the guard that turns "my token
  broke" into a held-back run instead of a wiped calendar.

Never commit `.env` or `data/` — both are git-ignored, and both hold live
refresh tokens.

## Reporting bugs

Open an issue — the **Bug report** form asks for everything needed:

- **Steps to reproduce** (numbered, copy-pasteable). A `DRY_RUN=true` run showing
  the wrong plan is the most useful thing you can attach.
- **Expected** vs. **actual** behavior.
- **Relevant log output** at `LOG_LEVEL=debug`, with event titles redacted if
  they are sensitive.
- **Versions**: Node, OS, and whether you run it bare or in Docker.

Please do not paste tokens, calendar IDs or attendee addresses into an issue.
For anything security-related see [SECURITY.md](SECURITY.md) instead.

## Proposing changes

Before writing code on anything bigger than a typo or a one-line fix, please
**open an issue first** using the **Proposal** form. This project deliberately
says no to a lot of features — see "What it doesn't do" in the README — and it is
better to find that out before you spend a weekend on a PR.

For small, obvious fixes (typos, broken links, a missing guard) — just open
the PR.

## Design constraints

These are not style preferences; they are the reasons the project looks the way
it does. A PR that breaks one of them needs to argue the case explicitly.

- **Zero dependencies.** Not "few" — zero, in `dependencies` and
  `devDependencies` alike. Tests run on the built-in `node:test`, HTTP goes
  through `fetch`, crypto through `node:crypto`. A PR adding a package needs a
  very good reason.
- **No database, no state file.** All state is rebuilt from the
  `[dvsync1:<key>:<hash>]` marker in each copy's description. If a change needs
  somewhere to remember something, that is a design smell worth discussing first.
- **The core knows nothing about HTTP.** `src/sync.js` operates on normalized
  events and on the adapter contract. Provider-specific quirks belong in
  `src/google.js` or `src/graph.js`.
- **Planning is a pure function.** `planDirection` decides; `syncDirection`
  executes. Keeping those apart is what lets the whole decision surface be
  tested without a network.
- **The marker format is a compatibility surface.** Changing `dvsync1`, the key
  derivation or the hash inputs orphans every copy that already exists in the
  wild: the next run will not recognize them, will delete them and recreate
  them. If a change is unavoidable, bump the marker version and say so loudly in
  the CHANGELOG.

## Commit conventions

This repo follows [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): short imperative description

Optional body explaining WHY, wrapped at 72 chars.
```

**Types**: `feat`, `fix`, `refactor`, `chore`, `docs`, `test`, `style`, `perf`,
`build`, `ci`.

**Rules of thumb**:

- One logical change per commit. Refactors and features are always separate.
- Each commit must leave the tree green (`npm test`) — `git bisect` depends on it.
- Subject ≤ 72 chars, no trailing period, imperative mood.
- No `WIP` / `fixup!` / `squash!` in the final history — `git rebase` first.

## Branching

- `main` — always deployable.
- Feature branches: `feat/<short-description>`.
- Fixes: `fix/<short-description>`.
- Chores: `chore/<short-description>`.

## Pull request checklist

- [ ] `npm test` passes (CI repeats this on Node 20, 22 and 24)
- [ ] No new entries in `dependencies` or `devDependencies`
- [ ] Tests added or updated where it makes sense — behavior changes ship with
      their tests in the same commit
- [ ] README updated if a setting, a default or an exit code changed
- [ ] CHANGELOG updated for `feat` / `fix` / `perf`
- [ ] Comments explain **why**, not what; the diff already shows what

PR description should include **what** the change does, **why** it is needed
(link the issue), and **how to test** it — ideally as a `npm run dry` output
before and after. The pull request template asks for exactly this.

## What happens after you open a PR

- **CI runs on every push**: the test suite on Node 20, 22 and 24, a check that
  `dependencies` and `devDependencies` are still empty, and a Docker image build
  with a smoke test. All of it has to be green before a merge.
- **A maintainer review is requested automatically** (see `.github/CODEOWNERS`).
- **`main` requires linear history**, so PRs are rebased rather than merged with
  a merge commit. Every commit in your branch lands in `main` as you wrote it —
  which is the reason the commit conventions above are worth the trouble. Clean
  the branch up with `git rebase -i` before asking for a review.
- **Nobody force-pushes `main`** and the branch cannot be deleted. If you need
  history rewritten, say so in the PR and explain why.

## Tests

```bash
npm test
```

Built-in `node:test`, no runner, no config. Three layers:

- **Unit** — `marker`, `config`, `http`, `tokens`, `store`, `log`, and the sync
  core against fake adapters.
- **Adapter** — `google` and `graph` against fake HTTP, asserting the exact
  request shapes and the normalization of real-world response payloads.
- **Integration** — `integration.test.js` runs the whole flow through an
  in-memory fake of both APIs, including "a copy created in one pass must be
  recognized in the next".

`healthcheck.test.js` spawns the healthcheck as a child process, because it
communicates through its exit code the same way Docker consumes it.

## License of contributions

By submitting a PR you agree that your contribution is licensed under the
[MIT license](LICENSE) of this project.
