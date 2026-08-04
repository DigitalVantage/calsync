import test from 'node:test';
import assert from 'node:assert/strict';

import { HttpError } from '../src/http.js';
import { createTokenProvider } from '../src/tokens.js';

const silent = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

function memoryStore(initial = {}) {
  const data = { ...initial };
  return {
    data,
    get: (k) => data[k],
    set: (k, v) => {
      data[k] = v;
      return true;
    },
  };
}

/** http.form zwracajacy kolejne przygotowane odpowiedzi. */
function fakeHttp(responses) {
  const calls = [];
  const queue = [...responses];
  return {
    calls,
    form: async (url, params) => {
      calls.push(params);
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

const provider = (http, over = {}) =>
  createTokenProvider({
    name: 'test',
    tokenUrl: 'https://oauth.example.com/token',
    params: { client_id: 'cid' },
    refreshToken: 'env-token',
    http,
    log: silent,
    ...over,
  });

test('the access token is cached between passes', async () => {
  const http = fakeHttp([{ access_token: 'A', expires_in: 3600 }]);
  let clock = 0;
  const getToken = provider(http, { now: () => clock });

  assert.equal(await getToken(), 'A');
  clock += 5 * 60_000; // the next iteration of the loop
  assert.equal(await getToken(), 'A');
  assert.equal(http.calls.length, 1, 'a 5-minute loop must not hit the token endpoint every pass');
});

test('the token is refreshed just before it expires', async () => {
  const http = fakeHttp([
    { access_token: 'A', expires_in: 3600 },
    { access_token: 'B', expires_in: 3600 },
  ]);
  let clock = 0;
  const getToken = provider(http, { now: () => clock });

  await getToken();
  clock += 3600_000; // token wygasl
  assert.equal(await getToken(), 'B');
});

test('a rotated refresh token goes into the store and is used from then on', async () => {
  const store = memoryStore();
  const http = fakeHttp([
    { access_token: 'A', expires_in: 3600, refresh_token: 'rotated-1' },
    { access_token: 'B', expires_in: 3600, refresh_token: 'rotated-2' },
  ]);
  let clock = 0;
  const getToken = provider(http, { store, now: () => clock });

  await getToken();
  assert.equal(store.data['test.refresh_token'], 'rotated-1');
  clock += 2 * 3600_000; // the access token expired, another refresh is due
  await getToken();
  assert.equal(http.calls[1].refresh_token, 'rotated-1', 'the second refresh already uses the rotated token');
  assert.equal(store.data['test.refresh_token'], 'rotated-2');
});

test('startup uses the stored token, not the configured one', async () => {
  const store = memoryStore({ 'test.refresh_token': 'stored-token' });
  const http = fakeHttp([{ access_token: 'A', expires_in: 3600 }]);
  await provider(http, { store })();
  assert.equal(http.calls[0].refresh_token, 'stored-token');
});

test('a rejected stored token falls back to the configured one', async () => {
  const store = memoryStore({ 'test.refresh_token': 'stale-token' });
  const http = fakeHttp([
    new HttpError(400, 'POST', 'https://oauth.example.com/token', { error: 'invalid_grant' }),
    { access_token: 'A', expires_in: 3600 },
  ]);

  assert.equal(await provider(http, { store })(), 'A');
  assert.equal(http.calls[1].refresh_token, 'env-token');
});

test('invalid_grant on the configured token yields an actionable message', async () => {
  const http = fakeHttp([new HttpError(400, 'POST', 'https://oauth.example.com/token', { error: 'invalid_grant' })]);
  await assert.rejects(() => provider(http)(), /OAuth bootstrap/);
});

test('a response with no access_token does not pass silently', async () => {
  await assert.rejects(() => provider(fakeHttp([{ token_type: 'Bearer' }]))(), /no access_token/);
});
