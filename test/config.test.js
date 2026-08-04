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

test('domyslne wartosci sa bezpieczne', () => {
  const cfg = loadConfig(minimal);
  assert.equal(cfg.google.calendarId, 'primary');
  assert.equal(cfg.ms.tenant, 'common');
  assert.equal(cfg.copyTitles, false, 'tytuly domyslnie nie wyciekaja na druga strone');
  assert.equal(cfg.skipAllDay, true);
  assert.equal(cfg.directions, 'both');
  assert.equal(cfg.dryRun, false);
  assert.equal(cfg.intervalMin, 0, 'domyslnie jeden przebieg - petla tylko na zadanie');
  assert.equal(cfg.maxDeletesPerRun, 25);
});

test('brakujace zmienne zglaszane sa naraz', () => {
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

test('--dry-run z argv wlacza tryb probny', () => {
  assert.equal(loadConfig(minimal, ['--dry-run']).dryRun, true);
});

test('smieciowa wartosc boolowska konczy sie bledem, nie cicha zmiana zachowania', () => {
  // Klasyczna pulapka: `docker run --env-file` bierze komentarz na koncu
  // linii jako czesc wartosci.
  assert.throws(
    () => loadConfig({ ...minimal, COPY_TITLES: 'false        # komentarz' }),
    /COPY_TITLES/,
  );
});

test('zly kierunek i zle okno sa odrzucane', () => {
  assert.throws(() => loadConfig({ ...minimal, DIRECTIONS: 'g2g' }), /DIRECTIONS/);
  assert.throws(() => loadConfig({ ...minimal, WINDOW_FUTURE_DAYS: '0' }), /WINDOW_FUTURE_DAYS/);
  assert.throws(() => loadConfig({ ...minimal, WINDOW_PAST_DAYS: 'siedem' }), /WINDOW_PAST_DAYS/);
});

test('pusty TOKEN_STORE wylacza zapis stanu', () => {
  assert.equal(loadConfig({ ...minimal, TOKEN_STORE: '' }).tokenStorePath, '');
  assert.equal(loadConfig(minimal).tokenStorePath, 'data/tokens.json');
});
