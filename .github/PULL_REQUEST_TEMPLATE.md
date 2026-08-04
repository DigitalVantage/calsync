<!--
Small obvious fixes can go straight to a PR. For anything bigger, please open an
issue first — see CONTRIBUTING.md, "Proposing changes".
-->

## What

<!-- What the change does. The diff shows the how; this is the summary. -->

## Why

<!-- Link the issue. If the decision was not obvious, name the trade-off you weighed. -->

Closes #

## How to test

<!--
Ideally a `npm run dry` output from before and after, with a narrow
WINDOW_FUTURE_DAYS. Redact event titles and never paste credentials.
-->

## Checklist

- [ ] `node --test` passes
- [ ] No new entries in `dependencies` or `devDependencies`
- [ ] Behavior changes ship with their tests in the same commit
- [ ] README updated if a setting, a default or an exit code changed
- [ ] CHANGELOG updated for `feat` / `fix` / `perf`
- [ ] Every commit leaves the tree green — `git bisect` depends on it
- [ ] Conventional Commit subjects, imperative, ≤ 72 chars, no `WIP` / `fixup!`
- [ ] The `dvsync1` marker format is untouched, or the change is called out loudly in the CHANGELOG
