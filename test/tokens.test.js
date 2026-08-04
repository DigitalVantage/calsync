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

test('access token jest cache-owany miedzy przebiegami', async () => {
  const http = fakeHttp([{ access_token: 'A', expires_in: 3600 }]);
  let clock = 0;
  const getToken = provider(http, { now: () => clock });

  assert.equal(await getToken(), 'A');
  clock += 5 * 60_000; // kolejny przebieg petli
  assert.equal(await getToken(), 'A');
  assert.equal(http.calls.length, 1, 'petla co 5 minut nie moze bic w endpoint tokenow co przebieg');
});

test('token jest odswiezany przed samym wygasnieciem', async () => {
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

test('zrotowany refresh token trafia do magazynu i jest uzywany dalej', async () => {
  const store = memoryStore();
  const http = fakeHttp([
    { access_token: 'A', expires_in: 3600, refresh_token: 'rotated-1' },
    { access_token: 'B', expires_in: 3600, refresh_token: 'rotated-2' },
  ]);
  let clock = 0;
  const getToken = provider(http, { store, now: () => clock });

  await getToken();
  assert.equal(store.data['test.refresh_token'], 'rotated-1');
  clock += 2 * 3600_000; // access token wygasl, potrzebne kolejne odswiezenie
  await getToken();
  assert.equal(http.calls[1].refresh_token, 'rotated-1', 'drugie odswiezenie idzie juz nowym tokenem');
  assert.equal(store.data['test.refresh_token'], 'rotated-2');
});

test('start korzysta z tokenu z magazynu, nie z konfiguracji', async () => {
  const store = memoryStore({ 'test.refresh_token': 'stored-token' });
  const http = fakeHttp([{ access_token: 'A', expires_in: 3600 }]);
  await provider(http, { store })();
  assert.equal(http.calls[0].refresh_token, 'stored-token');
});

test('odrzucony token z magazynu cofa nas do tokenu z konfiguracji', async () => {
  const store = memoryStore({ 'test.refresh_token': 'stale-token' });
  const http = fakeHttp([
    new HttpError(400, 'POST', 'https://oauth.example.com/token', { error: 'invalid_grant' }),
    { access_token: 'A', expires_in: 3600 },
  ]);

  assert.equal(await provider(http, { store })(), 'A');
  assert.equal(http.calls[1].refresh_token, 'env-token');
});

test('invalid_grant na tokenie z konfiguracji daje komunikat mowiacy co zrobic', async () => {
  const http = fakeHttp([new HttpError(400, 'POST', 'https://oauth.example.com/token', { error: 'invalid_grant' })]);
  await assert.rejects(() => provider(http)(), /bootstrap OAuth/);
});

test('odpowiedz bez access_token nie przechodzi po cichu', async () => {
  await assert.rejects(() => provider(fakeHttp([{ token_type: 'Bearer' }]))(), /bez access_token/);
});
