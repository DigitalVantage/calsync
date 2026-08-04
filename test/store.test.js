import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { createStore } from '../src/store.js';

/** Collects warnings so a test can assert on them without touching the console. */
function fakeLog() {
  const warns = [];
  return { warns, error: () => {}, warn: (m) => warns.push(m), info: () => {}, debug: () => {} };
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'calsync-store-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('an empty path yields a no-op store', () => {
  const store = createStore('');
  assert.equal(store.get('anything'), undefined);
  assert.equal(store.set('anything', 'value'), false, 'a disabled store reports that it did not persist');
});

test('a written value survives into a fresh store instance', (t) => {
  const file = join(tempDir(t), 'tokens.json');

  assert.equal(createStore(file).set('ms.refresh_token', 'r2'), true);

  // A fresh instance means a fresh cache - this reads from disk, not from memory.
  assert.equal(createStore(file).get('ms.refresh_token'), 'r2');
});

test('the store keeps entries side by side instead of overwriting the file', (t) => {
  const file = join(tempDir(t), 'tokens.json');
  const store = createStore(file);

  store.set('google.refresh_token', 'g1');
  store.set('ms.refresh_token', 'm1');

  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
    'google.refresh_token': 'g1',
    'ms.refresh_token': 'm1',
  });
});

test('writing an unchanged value does not touch the file', (t) => {
  const dir = tempDir(t);
  const file = join(dir, 'tokens.json');
  const store = createStore(file);
  store.set('ms.refresh_token', 'r1');

  // Deleting the file makes any further write observable: if the store wrote
  // again, the file would come back.
  rmSync(file);
  assert.equal(store.set('ms.refresh_token', 'r1'), true, 'an unchanged value still counts as stored');
  assert.deepEqual(readdirSync(dir), [], 'no write happened');
});

test('the token file is not world-readable', (t) => {
  const file = join(tempDir(t), 'tokens.json');
  createStore(file).set('ms.refresh_token', 'secret');

  assert.equal(statSync(file).mode & 0o077, 0, 'a refresh token must not be readable by other users');
});

test('no temporary file is left behind after a write', (t) => {
  const dir = tempDir(t);
  createStore(join(dir, 'tokens.json')).set('ms.refresh_token', 'r1');

  assert.deepEqual(readdirSync(dir), ['tokens.json']);
});

test('a missing file starts an empty state without warning', (t) => {
  const log = fakeLog();
  const store = createStore(join(tempDir(t), 'tokens.json'), log);

  assert.equal(store.get('ms.refresh_token'), undefined);
  assert.deepEqual(log.warns, [], 'a first run is not an error worth reporting');
});

test('corrupt JSON does not block startup', (t) => {
  const file = join(tempDir(t), 'tokens.json');
  writeFileSync(file, '{ this is not json');
  const log = fakeLog();

  const store = createStore(file, log);

  assert.equal(store.get('ms.refresh_token'), undefined);
  assert.equal(log.warns.length, 1);
  assert.match(log.warns[0], /Cannot read/);
  assert.equal(store.set('ms.refresh_token', 'r1'), true, 'a truncated file is overwritten, not fatal');
});

test('a file holding a JSON non-object is treated as empty state', (t) => {
  const file = join(tempDir(t), 'tokens.json');
  writeFileSync(file, '"just a string"');

  assert.equal(createStore(file).get('ms.refresh_token'), undefined);
});

test('an unwritable path is reported once and never throws', (t) => {
  const dir = tempDir(t);
  // A file where a directory is expected: mkdirSync fails with ENOTDIR.
  writeFileSync(join(dir, 'blocked'), 'not a directory');
  const log = fakeLog();
  const store = createStore(join(dir, 'blocked', 'tokens.json'), log);

  assert.equal(store.set('ms.refresh_token', 'r1'), false);
  assert.equal(store.set('ms.refresh_token', 'r2'), false);

  // An unreadable path also warns once on load, so filter down to the write
  // warning - that is the one a 5-minute loop would otherwise repeat forever.
  const writeWarnings = log.warns.filter((m) => /Token rotation will not persist/.test(m));
  assert.equal(writeWarnings.length, 1, 'a loop every 5 minutes must not flood the log with the same warning');
});

test('a failed write still serves the value from memory', (t) => {
  const dir = tempDir(t);
  writeFileSync(join(dir, 'blocked'), 'not a directory');
  const store = createStore(join(dir, 'blocked', 'tokens.json'));

  store.set('ms.refresh_token', 'r1');

  // Without this the provider would redeem the old token again on the next pass
  // within the same process.
  assert.equal(store.get('ms.refresh_token'), 'r1');
});

test('nested directories are created on demand', (t) => {
  const file = join(tempDir(t), 'deep', 'nested', 'tokens.json');

  assert.equal(createStore(file).set('ms.refresh_token', 'r1'), true);
  assert.equal(createStore(file).get('ms.refresh_token'), 'r1');
});

test('an existing file is extended, not replaced', (t) => {
  const dir = tempDir(t);
  const file = join(dir, 'tokens.json');
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify({ 'google.refresh_token': 'g1' }));

  createStore(file).set('ms.refresh_token', 'm1');

  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
    'google.refresh_token': 'g1',
    'ms.refresh_token': 'm1',
  });
});
