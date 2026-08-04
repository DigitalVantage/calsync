import test from 'node:test';
import assert from 'node:assert/strict';

import { contentHash, makeMarker, readMarker, sourceKey } from '../src/marker.js';

test('znacznik przechodzi w obie strony', () => {
  const key = sourceKey('google', 'abc@google.com', '2026-08-03T09:00:00.000Z');
  const hash = contentHash('Zajete', '2026-08-03T09:00:00.000Z', '2026-08-03T10:00:00.000Z');
  assert.deepEqual(readMarker(makeMarker(key, hash)), { key, hash });
});

test('znacznik jest wylapywany z otaczajacego tekstu i z HTML-a', () => {
  const marker = makeMarker('g0123456789abcdef', 'aabbccddee');
  assert.equal(readMarker(`Kopia z Microsoft 365\n\n${marker}`).key, 'g0123456789abcdef');
  // Graph potrafi zwrocic tresc body jako HTML, nawet gdy zapisano ja jako text.
  assert.equal(readMarker(`<html><body><p>${marker}</p></body></html>`).hash, 'aabbccddee');
});

test('brak znacznika to null, nie wyjatek', () => {
  assert.equal(readMarker(undefined), null);
  assert.equal(readMarker(null), null);
  assert.equal(readMarker(''), null);
  assert.equal(readMarker('zwykly opis spotkania'), null);
  assert.equal(readMarker('[dvsync0:g123:abc]'), null, 'inna wersja znacznika jest ignorowana');
});

test('instancje serii cyklicznej dostaja rozne klucze mimo wspolnego iCalUID', () => {
  // To jest powod, dla ktorego start wchodzi do klucza. Google i Graph zwracaja
  // rozwiniete instancje serii, ale iCalUID maja jeden na cala serie.
  const uid = 'seria@google.com';
  const a = sourceKey('google', uid, '2026-08-03T09:00:00.000Z');
  const b = sourceKey('google', uid, '2026-08-10T09:00:00.000Z');
  assert.notEqual(a, b);
});

test('klucz jest deterministyczny i niesie prefiks strony', () => {
  const args = ['ms', 'uid-1', '2026-08-03T09:00:00.000Z'];
  assert.equal(sourceKey(...args), sourceKey(...args));
  assert.match(sourceKey('google', 'uid-1', 'x'), /^g[0-9a-f]{16}$/);
  assert.match(sourceKey('ms', 'uid-1', 'x'), /^m[0-9a-f]{16}$/);
  assert.throws(() => sourceKey('outlook', 'uid-1', 'x'), /Unknown source side/);
});

test('hash tresci reaguje na tytul i na koniec zdarzenia', () => {
  const base = ['Zajete', '2026-08-03T09:00:00.000Z', '2026-08-03T10:00:00.000Z'];
  assert.notEqual(contentHash(...base), contentHash('Inny tytul', base[1], base[2]));
  assert.notEqual(contentHash(...base), contentHash(base[0], base[1], '2026-08-03T11:00:00.000Z'));
  assert.equal(contentHash(...base), contentHash(...base));
});
