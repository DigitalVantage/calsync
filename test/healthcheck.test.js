import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../bin/healthcheck.js', import.meta.url));

/**
 * The healthcheck is a script that talks through its exit code, so the only
 * honest way to test it is to run it the way Docker does.
 */
function run(env) {
  const res = spawnSync(process.execPath, [SCRIPT], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  });
  return { code: res.status, stderr: res.stderr };
}

function heartbeat(t, ageMs) {
  const dir = mkdtempSync(join(tmpdir(), 'calsync-hb-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'heartbeat');
  if (ageMs !== null) writeFileSync(file, `${Date.now() - ageMs}\n`);
  return file;
}

test('single-pass mode is always healthy', (t) => {
  // INTERVAL_MINUTES=0 means the container is supposed to exit, so there is no
  // loop to watch and a missing heartbeat proves nothing.
  const file = heartbeat(t, null);

  assert.equal(run({ INTERVAL_MINUTES: '0', HEARTBEAT_FILE: file }).code, 0);
});

test('a missing INTERVAL_MINUTES is treated as single-pass mode', (t) => {
  const file = heartbeat(t, null);

  assert.equal(run({ HEARTBEAT_FILE: file }).code, 0);
});

test('a fresh heartbeat is healthy', (t) => {
  const file = heartbeat(t, 30_000);

  assert.equal(run({ INTERVAL_MINUTES: '5', HEARTBEAT_FILE: file }).code, 0);
});

test('two missed passes are still tolerated', (t) => {
  // Limit for a 5-minute interval is 3 intervals plus two minutes = 17 minutes.
  const file = heartbeat(t, 16 * 60_000);

  assert.equal(run({ INTERVAL_MINUTES: '5', HEARTBEAT_FILE: file }).code, 0, 'a brief API outage must not restart the container');
});

test('a stale heartbeat is unhealthy', (t) => {
  const file = heartbeat(t, 20 * 60_000);

  const { code, stderr } = run({ INTERVAL_MINUTES: '5', HEARTBEAT_FILE: file });
  assert.equal(code, 1);
  assert.match(stderr, /Last pass was/);
});

test('a missing heartbeat file in continuous mode is unhealthy', (t) => {
  const file = heartbeat(t, null);

  const { code, stderr } = run({ INTERVAL_MINUTES: '5', HEARTBEAT_FILE: file });
  assert.equal(code, 1);
  assert.match(stderr, /No pass trace/);
});

test('a heartbeat file holding junk is unhealthy', (t) => {
  const file = heartbeat(t, 0);
  writeFileSync(file, 'not a timestamp\n');

  assert.equal(run({ INTERVAL_MINUTES: '5', HEARTBEAT_FILE: file }).code, 1);
});

test('an empty heartbeat file is unhealthy', (t) => {
  const file = heartbeat(t, 0);
  writeFileSync(file, '');

  assert.equal(run({ INTERVAL_MINUTES: '5', HEARTBEAT_FILE: file }).code, 1);
});
