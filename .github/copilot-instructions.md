<!-- Generated from dv-docs/standards/ (universal/commits.md @ ae35f54, universal/engineering.md @ d8888ab). Edit it there; changes made here are overwritten. -->

# Commits, changelog and releases

Applies to every Digital Vantage repository.

## One commit is one logical change

- **Revertable on its own.** `git revert <sha>` must not take three unrelated things with it.
- **Reviewable in five minutes,** read top to bottom. Roughly 50–300 changed lines is a guide, not a
  rule: a mechanical rename across 30 files is a legitimate large commit.
- **Together:** a code change, its tests and its type or documentation updates. A database migration
  and the code that uses it, when they cannot be split without breaking the build.
- **Apart:** refactor and feature, always; refactor first, then the feature, then the fix. Formatting
  or lint mass-fixes in their own `style:` or `chore(format):` commit, with its SHA added to
  `.git-blame-ignore-revs`. Major dependency bumps one package per commit; patch bumps may be grouped
  in one `chore(deps):` commit.
- **Every commit leaves the tree green:** lint, types, tests and ideally the build pass on each
  commit, so `git bisect` works.
- **Tests:** a behaviour change ships its tests in the same commit. Fixing a flaky test, or adding a
  missing test to existing code, is its own `test:` commit.

## Message format: Conventional Commits

```text
<type>(<scope>): imperative summary, at most ~72 characters, no full stop

Optional body: WHY, not what; the diff shows what. Wrap at ~72
characters. If the decision was not obvious, state the trade-off.
```

- **Types:** `feat`, `fix`, `refactor`, `perf`, `chore`, `docs`, `test`, `style`, `build`, `ci`.
- **One scope per commit.** A subject joined with "and" or "+" is two commits.
- **Never as a title:** `WIP`, `fix`, `stuff`, `update`. Clean them up before merging.
- **No signatures and no AI attribution:** no `Co-Authored-By`, no GPG signing, no "generated with"
  lines in commits or pull requests.

## CHANGELOG

- In a repository with a `CHANGELOG.md`, every `feat`, `fix` and `perf` commit adds its entry under
  `## [Unreleased]` in the same commit, grouped under `### Added`, `### Fixed`, `### Changed`. A
  repository may add more types (some count `refactor` as releasable). `chore`, `style`, `test`, `build`, `ci` and
  `docs` need no entry.
- Where release automation exists, never write a version number by hand: it renames `[Unreleased]`
  to the version it computes from the commit types.

## Branches and pull requests

- Work on a branch and open a pull request into the default branch. Nothing reaches the production
  branch without the maintainer's explicit approval of that specific release.
- **Exception: documentation-only commits** that change nothing but `TODO.md`, `CHANGELOG.md` or
  `docs/**` go straight to the default branch, without a branch or pull request. A commit touching
  anything else (code, configuration, `.claude/`, Markdown that a site publishes, such as
  `content/`) is not documentation-only.
- Push only when asked to.

# Engineering standards

Applies to every Digital Vantage repository, whatever the stack. A repository's own instructions add
to these; where they are stricter, they win.

## Before writing code

- **Read what exists first.** Check the fields, collections, plugins, hooks, routes, redirects and
  configuration already in the repository. Say what they can and cannot do, then propose the
  smallest change that works, or none.
- **Follow the repository's patterns.** Copy the way the codebase already solves the same problem.
  Introduce a new pattern only with a stated reason.
- **Where existing code breaks these standards, the standards win for new code.** Do not copy the
  violation; do not fix old violations outside the task either. That is a separate change.

## Design principles

- **Single responsibility.** One component or function does one thing. A component that holds
  state, fetches data, validates and renders is several components.
- **Open/closed.** Extend through props, composition (`children`) and variants, not by editing a
  shared component for one caller.
- **Small interfaces.** Do not make a consumer pass 20 props when it uses 3.
- **Depend on contracts.** Components take data and callbacks through props; the data layer stays
  outside the presentation.
- **KISS.** The simplest working solution wins. Readability over brevity over cleverness.
- **DRY, but not early.** Two similar pieces are a coincidence; the third is a reason to abstract.
- **YAGNI.** No props, options or branches "for later". Unused code is debt.
- **Boy Scout rule.** Leave the code you touch a little cleaner, without touching unrelated code in
  the same commit.

## Quality bar

- **"Done" means good from every point of view:** visitor, editor and admin, SEO, accessibility
  (WCAG 2.1 AA), performance, security, maintenance. Working is not enough.
- **No shortcuts that only satisfy a check:** no file name as `alt`, no `TODO` left as a stub, no
  patch on a patch, no second mechanism doing what an existing one does. If the proper fix is larger,
  say so instead of trimming scope silently.
- **Visual changes are checked rendered,** in a browser, not only through an API or a test.

## Repository hygiene

- **No one-off scripts in the repository.** Scripts for a single migration, import, comparison, data
  fix or diagnosis stay outside it, together with their data, and are not added to `package.json`.
  Permanent tooling is added only when the maintainer agrees to it.
- **Lint suppressions are a frozen backlog, not an escape hatch.** Where a repository has
  `eslint-suppressions.json`, it lists violations that existed when a rule arrived. Never add to it
  to get new code past lint; fix the code. It grows only when a new rule is introduced
  (`--suppress-rule <rule>`). After fixing a frozen violation, run the repository's lint script with
  `--prune-suppressions` (e.g. `pnpm lint --prune-suppressions`) and commit the smaller file: lint
  fails while a suppression no longer matches anything.
- **Never commit** `.env` files, keys, credentials or database dumps.
- **No commented-out code** and no unused imports or variables.
- **Tasks live in one task list,** the one the repository's README or `CLAUDE.md` names (usually
  `TODO.md`). Mark finished tasks `[x]`; do not start a second list.
- **Code, comments, commits, pull requests and documentation are in English.** Text a site shows to
  its visitors stays in the site's languages.
