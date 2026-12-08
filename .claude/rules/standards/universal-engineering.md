<!-- Generated from dv-docs/standards/universal/engineering.md @ d8888ab. Edit it there; changes made here are overwritten. -->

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
