<!-- Generated from dv-docs/standards/universal/commits.md @ ae35f54. Edit it there; changes made here are overwritten. -->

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
