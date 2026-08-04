import test from 'node:test';
import assert from 'node:assert/strict';

import { createLogger } from '../src/log.js';

/** Splits the two console channels so a test can tell them apart. */
function fakeSink() {
  const out = [];
  const err = [];
  return {
    out,
    err,
    log: (...a) => out.push(a.join(' ')),
    error: (...a) => err.push(a.join(' ')),
  };
}

const at = (iso) => () => new Date(iso);

test('the default level lets info through and suppresses debug', () => {
  const sink = fakeSink();
  const log = createLogger({ sink });

  log.info('visible');
  log.debug('hidden');

  assert.equal(sink.out.length, 1);
  assert.match(sink.out[0], /visible/);
});

test('level ordering decides what is emitted', () => {
  const sink = fakeSink();
  const log = createLogger({ level: 'warn', sink });

  log.error('e');
  log.warn('w');
  log.info('i');
  log.debug('d');

  assert.deepEqual(sink.err.map((l) => l.split(' ').pop()), ['e', 'w']);
  assert.deepEqual(sink.out, [], 'nothing below warn reaches the output');
});

test('debug level lets everything through', () => {
  const sink = fakeSink();
  const log = createLogger({ level: 'debug', sink });

  log.error('e');
  log.warn('w');
  log.info('i');
  log.debug('d');

  assert.equal(sink.err.length, 2);
  assert.equal(sink.out.length, 2);
});

test('warnings and errors go to stderr, the rest to stdout', () => {
  const sink = fakeSink();
  const log = createLogger({ level: 'debug', sink });

  log.error('e');
  log.warn('w');
  log.info('i');
  log.debug('d');

  // `docker logs` keeps the streams apart, and so should we.
  assert.ok(sink.err.every((l) => /\b(ERROR|WARN)\b/.test(l)));
  assert.ok(sink.out.every((l) => /\b(INFO|DEBUG)\b/.test(l)));
});

test('a line carries a second-resolution timestamp and a padded level', () => {
  const sink = fakeSink();
  createLogger({ sink, clock: at('2026-08-04T09:45:28.123Z') }).info('message');

  assert.equal(sink.out[0], '2026-08-04 09:45:28 INFO  message');
});

test('an unknown level falls back to info instead of going silent', () => {
  const sink = fakeSink();
  const log = createLogger({ level: 'verbose', sink });

  log.info('visible');
  log.debug('hidden');

  assert.equal(sink.out.length, 1, 'a typo in LOG_LEVEL must not swallow the logs');
});

test('extra arguments are passed through to the sink', () => {
  const sink = fakeSink();
  createLogger({ sink, clock: at('2026-08-04T09:45:28.000Z') }).info('count', 7);

  assert.equal(sink.out[0], '2026-08-04 09:45:28 INFO  count 7');
});
