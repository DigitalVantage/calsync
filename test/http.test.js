import test from 'node:test';
import assert from 'node:assert/strict';

import { HttpError, createHttpClient } from '../src/http.js';

/** A response shaped the way the client consumes it. */
function response(status, body = '', headers = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => lower[k.toLowerCase()] ?? null },
    text: async () => body,
  };
}

/** A client that records the waits it slept, with no randomness in the backoff. */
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

test('429 is retried and Retry-After is honored', async () => {
  const { http, calls, waits } = clientOver([
    response(429, 'slow down', { 'Retry-After': '2' }),
    response(200, '{"ok":true}'),
  ]);

  assert.deepEqual(await http.json('https://api.example.com/v1/events'), { ok: true });
  assert.equal(calls.length, 2);
  assert.deepEqual(waits, [2000], 'we wait as long as the server says, not as long as the backoff would');
});

test('a Google rate-limit 403 is retried, a plain 403 is not', async () => {
  const throttled = clientOver([
    response(403, '{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}'),
    response(200, '{"ok":true}'),
  ]);
  assert.deepEqual(await throttled.http.json('https://api.example.com/v1/events'), { ok: true });

  const forbidden = clientOver([response(403, '{"error":{"message":"forbidden"}}')]);
  await assert.rejects(() => forbidden.http.json('https://api.example.com/v1/events'), (e) => {
    assert.equal(e.status, 403);
    return true;
  });
  assert.equal(forbidden.calls.length, 1, 'missing permissions will not fix themselves on retry');
});

test('backoff grows exponentially when the server sends no Retry-After', async () => {
  const { http, waits } = clientOver([response(503), response(503), response(200, '{}')]);
  await http.json('https://api.example.com/v1/events');
  assert.deepEqual(waits, [500, 1000]);
});

test('exhausting the retries throws with the status code', async () => {
  const { http, calls } = clientOver([response(503), response(503), response(503)], { retries: 2 });
  await assert.rejects(() => http.json('https://api.example.com/v1/events'), (e) => {
    assert.ok(e instanceof HttpError);
    assert.equal(e.status, 503);
    return true;
  });
  assert.equal(calls.length, 3, 'the first attempt plus two retries');
});

test('a network error is retried', async () => {
  const { http, calls } = clientOver([new Error('ECONNRESET'), response(200, '{"ok":true}')]);
  assert.deepEqual(await http.json('https://api.example.com/v1/events'), { ok: true });
  assert.equal(calls.length, 2);
});

test('a hung request is abandoned on its deadline and retried', async () => {
  const signals = [];
  const http = createHttpClient({
    retries: 1,
    timeoutMs: 5,
    sleep: async () => {},
    // Never answers - the request only ends when its deadline aborts it.
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        signals.push(init.signal);
        // AbortSignal.timeout's timer is unref'd, and this fake performs no real
        // I/O, so nothing here would hold the event loop open: it drains, the
        // deadline never fires and the request hangs forever. A ref'd timer
        // stands in for the socket a real fetch would be keeping alive.
        const socket = setTimeout(() => {}, 1_000);
        init.signal.addEventListener('abort', () => {
          clearTimeout(socket);
          reject(init.signal.reason);
        });
      }),
  });

  await assert.rejects(() => http.json('https://api.example.com/v1/events'), /network error/);
  assert.equal(signals.length, 2, 'the first attempt plus one retry');
  assert.notEqual(signals[0], signals[1], 'each attempt gets a deadline of its own');
});

test('a body that stalls midway is retried like any other network failure', async () => {
  let attempts = 0;
  const http = createHttpClient({
    retries: 1,
    sleep: async () => {},
    fetchImpl: async () => {
      attempts++;
      return attempts === 1
        ? { ok: true, status: 200, headers: { get: () => null }, text: async () => { throw new Error('aborted'); } }
        : response(200, '{"ok":true}');
    },
  });

  assert.deepEqual(await http.json('https://api.example.com/v1/events'), { ok: true });
  assert.equal(attempts, 2);
});

test('an HTTP error carries the parsed body for analysis', async () => {
  const { http } = clientOver([response(400, '{"error":"invalid_grant"}')]);
  await assert.rejects(() => http.form('https://oauth.example.com/token', { a: 1 }), (e) => {
    assert.deepEqual(e.body, { error: 'invalid_grant' });
    assert.match(e.message, /invalid_grant/);
    return true;
  });
});

test('the error message does not drag the query string along', async () => {
  const { http } = clientOver([response(400, 'nope')]);
  await assert.rejects(
    () => http.json('https://api.example.com/v1/events?timeMin=2026-08-03&pageToken=a-very-long-token'),
    (e) => {
      assert.equal(e.message.includes('pageToken'), false);
      assert.match(e.message, /https:\/\/api\.example\.com\/v1\/events -> 400/);
      return true;
    },
  );
});

test('204 and tolerated statuses return null instead of throwing', async () => {
  const empty = clientOver([response(204)]);
  assert.equal(await empty.http.json('https://api.example.com/v1/events/1', { method: 'DELETE' }), null);

  const gone = clientOver([response(410, 'Gone')]);
  assert.equal(
    await gone.http.json('https://api.example.com/v1/events/1', { method: 'DELETE', tolerate: [404, 410] }),
    null,
    'deleting something already gone counts as success',
  );
});

test('json sets the headers, form encodes the parameters', async () => {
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
