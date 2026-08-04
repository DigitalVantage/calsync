import test from 'node:test';
import assert from 'node:assert/strict';

import { loadConfig } from '../src/config.js';

const minimal = {
  GOOGLE_CLIENT_ID: 'gid',
  GOOGLE_CLIENT_SECRET: 'gsecret',
  GOOGLE_REFRESH_TOKEN: 'gtoken',
  MS_CLIENT_ID: 'mid',
  MS_REFRESH_TOKEN: 'mtoken',
};

test('defaults are safe', () => {
  const cfg = loadConfig(minimal);
  assert.equal(cfg.google.calendarId, 'primary');
  assert.equal(cfg.ms.tenant, 'common');
  assert.equal(cfg.copyTitles, false, 'titles do not leak to the other side by default');
  assert.equal(cfg.busyTitle, 'Busy');
  assert.equal(cfg.skipAllDay, true);
  assert.equal(cfg.directions, 'both');
  assert.equal(cfg.dryRun, false);
  assert.equal(cfg.intervalMin, 0, 'a single pass by default - the loop only on request');
  assert.equal(cfg.maxDeletesPerRun, 25);
});

test('missing variables are reported all at once', () => {
  assert.throws(
    () => loadConfig({ GOOGLE_CLIENT_ID: 'gid' }),
    (e) => {
      assert.match(e.message, /GOOGLE_CLIENT_SECRET/);
      assert.match(e.message, /GOOGLE_REFRESH_TOKEN/);
      assert.match(e.message, /MS_CLIENT_ID/);
      assert.match(e.message, /MS_REFRESH_TOKEN/);
      assert.doesNotMatch(e.message, /GOOGLE_CLIENT_ID/);
      return true;
    },
  );
});

test('--dry-run in argv enables dry run mode', () => {
  assert.equal(loadConfig(minimal, ['--dry-run']).dryRun, true);
});

test('a junk boolean value fails loudly instead of silently changing behavior', () => {
  // The classic trap: `docker run --env-file` takes a trailing comment
  // as part of the value.
  assert.throws(
    () => loadConfig({ ...minimal, COPY_TITLES: 'false        # comment' }),
    /COPY_TITLES/,
  );
});

test('a bad direction and a bad window are rejected', () => {
  assert.throws(() => loadConfig({ ...minimal, DIRECTIONS: 'g2g' }), /DIRECTIONS/);
  assert.throws(() => loadConfig({ ...minimal, WINDOW_FUTURE_DAYS: '0' }), /WINDOW_FUTURE_DAYS/);
  assert.throws(() => loadConfig({ ...minimal, WINDOW_PAST_DAYS: 'seven' }), /WINDOW_PAST_DAYS/);
});

test('an empty TOKEN_STORE disables state persistence', () => {
  assert.equal(loadConfig({ ...minimal, TOKEN_STORE: '' }).tokenStorePath, '');
  assert.equal(loadConfig(minimal).tokenStorePath, 'data/tokens.json');
});
