# Security Policy

## Reporting a vulnerability

Email `security@digitalvantage.pl`. Please do not open a public issue for
anything exploitable.

Include what you did, what happened, and what you expected. A proof of concept
helps. We will confirm receipt and keep you posted on the fix.

## Scope worth knowing about

calsync handles OAuth refresh tokens for two calendar providers, so the
interesting surface is narrow and well defined:

- **`.env`** holds long-lived refresh tokens in plain text. It is git-ignored;
  keep it out of images and out of backups you would not treat as secrets.
- **`TOKEN_STORE`** (`data/tokens.json` by default) holds the rotated Microsoft
  refresh token. It is written with mode `0600`. The volume it lives on deserves
  the same treatment as the `.env` file.
- **Logs** never contain tokens. Request URLs are logged without the query
  string precisely so that nothing sensitive leaks through parameters.
- **Copies carry no content.** By default a copy is an empty busy block titled
  from `BUSY_TITLE`, with no attendees, no links and no description beyond the
  marker. Setting `COPY_TITLES=true` deliberately moves real meeting titles to
  the other calendar - that is a data-flow decision, not a bug.

## Supported versions

The latest release on `main` is the supported one.
