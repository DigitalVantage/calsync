import test from 'node:test';
import assert from 'node:assert/strict';

import { HttpError, createHttpClient } from '../src/http.js';

/** Odpowiedz o ksztalcie, ktorego uzywa klient. */
function response(status, body = '', headers = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => lower[k.toLowerCase()] ?? null },
    text: async () => body,
  };
}

/** Klient z zapisem odczekanych pauz i bez losowosci w backoffie. */
function clientOver(responses, { retries = 4 } = {}) {
  const calls = [];
  const waits = [];
  const queue = [...responses];
  const http = createHttpClient({
    retries,
    random: () => 0.5,
    sleep: async (ms) => waits.push(ms),
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  });
  return { http, calls, waits };
}

test('429 jest ponawiane, a Retry-After respektowany', async () => {
  const { http, calls, waits } = clientOver([
    response(429, 'slow down', { 'Retry-After': '2' }),
    response(200, '{"ok":true}'),
  ]);

  assert.deepEqual(await http.json('https://api.example.com/v1/events'), { ok: true });
  assert.equal(calls.length, 2);
  assert.deepEqual(waits, [2000], 'czekamy tyle, ile kaze serwer, nie tyle co backoff');
});

test('403 z limitem Google jest ponawiane, zwykle 403 nie', async () => {
  const throttled = clientOver([
    response(403, '{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}'),
    response(200, '{"ok":true}'),
  ]);
  assert.deepEqual(await throttled.http.json('https://api.example.com/v1/events'), { ok: true });

  const forbidden = clientOver([response(403, '{"error":{"message":"brak dostepu"}}')]);
  await assert.rejects(() => forbidden.http.json('https://api.example.com/v1/events'), (e) => {
    assert.equal(e.status, 403);
    return true;
  });
  assert.equal(forbidden.calls.length, 1, 'brak uprawnien nie naprawi sie przez ponowienie');
});

test('backoff rosnie wykladniczo, gdy serwer nie podaje Retry-After', async () => {
  const { http, waits } = clientOver([response(503), response(503), response(200, '{}')]);
  await http.json('https://api.example.com/v1/events');
  assert.deepEqual(waits, [500, 1000]);
});

test('wyczerpanie prob konczy sie bledem z kodem statusu', async () => {
  const { http, calls } = clientOver([response(503), response(503), response(503)], { retries: 2 });
  await assert.rejects(() => http.json('https://api.example.com/v1/events'), (e) => {
    assert.ok(e instanceof HttpError);
    assert.equal(e.status, 503);
    return true;
  });
  assert.equal(calls.length, 3, 'pierwsza proba plus dwa ponowienia');
});

test('blad sieci jest ponawiany', async () => {
  const { http, calls } = clientOver([new Error('ECONNRESET'), response(200, '{"ok":true}')]);
  assert.deepEqual(await http.json('https://api.example.com/v1/events'), { ok: true });
  assert.equal(calls.length, 2);
});

test('blad HTTP niesie sparsowana tresc do dalszej analizy', async () => {
  const { http } = clientOver([response(400, '{"error":"invalid_grant"}')]);
  await assert.rejects(() => http.form('https://oauth.example.com/token', { a: 1 }), (e) => {
    assert.deepEqual(e.body, { error: 'invalid_grant' });
    assert.match(e.message, /invalid_grant/);
    return true;
  });
});

test('komunikat bledu nie wlecze za soba query stringa', async () => {
  const { http } = clientOver([response(400, 'nope')]);
  await assert.rejects(
    () => http.json('https://api.example.com/v1/events?timeMin=2026-08-03&pageToken=dlugi-token'),
    (e) => {
      assert.equal(e.message.includes('pageToken'), false);
      assert.match(e.message, /https:\/\/api\.example\.com\/v1\/events -> 400/);
      return true;
    },
  );
});

test('204 i statusy tolerowane zwracaja null zamiast rzucac', async () => {
  const empty = clientOver([response(204)]);
  assert.equal(await empty.http.json('https://api.example.com/v1/events/1', { method: 'DELETE' }), null);

  const gone = clientOver([response(410, 'Gone')]);
  assert.equal(
    await gone.http.json('https://api.example.com/v1/events/1', { method: 'DELETE', tolerate: [404, 410] }),
    null,
    'kasowanie czegos, czego juz nie ma, to sukces',
  );
});

test('json ustawia naglowki, form koduje parametry', async () => {
  const j = clientOver([response(200, '{}')]);
  await j.http.json('https://api.example.com/v1/events', {
    token: 'abc',
    method: 'POST',
    body: { subject: 'x' },
    headers: { Prefer: 'outlook.timezone="UTC"' },
  });
  const { init } = j.calls[0];
  assert.equal(init.headers.Authorization, 'Bearer abc');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.equal(init.headers.Prefer, 'outlook.timezone="UTC"');
  assert.equal(init.body, '{"subject":"x"}');

  const f = clientOver([response(200, '{}')]);
  await f.http.form('https://oauth.example.com/token', { grant_type: 'refresh_token', refresh_token: 'r/1' });
  assert.equal(f.calls[0].init.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(String(f.calls[0].init.body), 'grant_type=refresh_token&refresh_token=r%2F1');
});
