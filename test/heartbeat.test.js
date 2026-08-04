import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { createHeartbeat } from '../src/heartbeat.js';

function fakeLog() {
  const warns = [];
  const debugs = [];
  return {
    warns,
    debugs,
    error: () => {},
    warn: (m) => warns.push(m),
    info: () => {},
    debug: (m) => debugs.push(m),
  };
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'calsync-hb-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('an empty path disables the heartbeat', () => {
  assert.equal(createHeartbeat('')(), false, 'a disabled heartbeat reports that it wrote nothing');
});

test('a touch writes the current timestamp', (t) => {
  const file = join(tempDir(t), 'heartbeat');

  assert.equal(createHeartbeat(file, undefined, () => 1_770_000_000_000)(), true);
  assert.equal(readFileSync(file, 'utf8'), '1770000000000\n');
});

test('a later touch overwrites the previous timestamp', (t) => {
  const file = join(tempDir(t), 'heartbeat');
  let clock = 1_000;
  const touch = createHeartbeat(file, undefined, () => clock);

  touch();
  clock = 2_000;
  touch();

  assert.equal(readFileSync(file, 'utf8'), '2000\n', 'the healthcheck must see the latest pass, not the first');
});

test('nested directories are created on demand', (t) => {
  const file = join(tempDir(t), 'deep', 'nested', 'heartbeat');

  assert.equal(createHeartbeat(file)(), true);
});

test('an unwritable path is reported and never throws', (t) => {
  const dir = tempDir(t);
  // A file where a directory is expected: mkdirSync fails with ENOTDIR.
  writeFileSync(join(dir, 'blocked'), 'not a directory');
  const log = fakeLog();

  const touch = createHeartbeat(join(dir, 'blocked', 'heartbeat'), log);

  assert.equal(touch(), false, 'a failed heartbeat must not abort the pass');
  assert.equal(log.debugs.length, 1);
});
