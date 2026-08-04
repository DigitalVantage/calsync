import test from 'node:test';
import assert from 'node:assert/strict';

import { contentHash, makeMarker, readMarker, sourceKey } from '../src/marker.js';

test('the marker round-trips', () => {
  const key = sourceKey('google', 'abc@google.com', '2026-08-03T09:00:00.000Z');
  const hash = contentHash('Zajete', '2026-08-03T09:00:00.000Z', '2026-08-03T10:00:00.000Z');
  assert.deepEqual(readMarker(makeMarker(key, hash)), { key, hash });
});

test('the marker is picked out of surrounding text and out of HTML', () => {
  const marker = makeMarker('g0123456789abcdef', 'aabbccddee');
  assert.equal(readMarker(`Copy from Microsoft 365\n\n${marker}`).key, 'g0123456789abcdef');
  // Graph can return the body as HTML even when it was written as text.
  assert.equal(readMarker(`<html><body><p>${marker}</p></body></html>`).hash, 'aabbccddee');
});

test('a missing marker is null, not an exception', () => {
  assert.equal(readMarker(undefined), null);
  assert.equal(readMarker(null), null);
  assert.equal(readMarker(''), null);
  assert.equal(readMarker('an ordinary meeting description'), null);
  assert.equal(readMarker('[dvsync0:g123:abc]'), null, 'a different marker version is ignored');
});

test('instances of a recurring series get different keys despite a shared iCalUID', () => {
  // This is why the start goes into the key. Google and Graph both return
  // expanded instances of a series, but the iCalUID is one for the whole series.
  const uid = 'series@google.com';
  const a = sourceKey('google', uid, '2026-08-03T09:00:00.000Z');
  const b = sourceKey('google', uid, '2026-08-10T09:00:00.000Z');
  assert.notEqual(a, b);
});

test('the key is deterministic and carries the side prefix', () => {
  const args = ['ms', 'uid-1', '2026-08-03T09:00:00.000Z'];
  assert.equal(sourceKey(...args), sourceKey(...args));
  assert.match(sourceKey('google', 'uid-1', 'x'), /^g[0-9a-f]{16}$/);
  assert.match(sourceKey('ms', 'uid-1', 'x'), /^m[0-9a-f]{16}$/);
  assert.throws(() => sourceKey('outlook', 'uid-1', 'x'), /Unknown source side/);
});

test('the content hash reacts to the title and the end time', () => {
  const base = ['Zajete', '2026-08-03T09:00:00.000Z', '2026-08-03T10:00:00.000Z'];
  assert.notEqual(contentHash(...base), contentHash('Another title', base[1], base[2]));
  assert.notEqual(contentHash(...base), contentHash(base[0], base[1], '2026-08-03T11:00:00.000Z'));
  assert.equal(contentHash(...base), contentHash(...base));
});
