import test from 'node:test';
import assert from 'node:assert/strict';

import { createCalendars } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createHttpClient } from '../src/http.js';
import { readMarker } from '../src/marker.js';
import { runOnce } from '../src/sync.js';

/**
 * Dwa kalendarze w pamieci, gadajace ksztaltami odpowiedzi prawdziwych API.
 * Test przechodzi przez pelna sciezke: budowa URL-i, tokeny, normalizacja,
 * serializacja i odczyt znacznika z wlasnorecznie utworzonej kopii.
 */
function fakeApi() {
  const google = new Map();
  const ms = new Map();
  let seq = 0;

  const reply = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  });

  async function fetchImpl(url, init = {}) {
    const { pathname } = new URL(String(url));
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;

    if (pathname.endsWith('/token')) return reply(200, { access_token: 'tok', expires_in: 3600 });

    if (pathname === '/calendar/v3/calendars/primary/events') {
      if (method === 'GET') return reply(200, { items: [...google.values()] });
      const id = `g${++seq}`;
      google.set(id, { id, iCalUID: `${id}@google.com`, ...body });
      return reply(200, google.get(id));
    }

    const googleItem = pathname.match(/^\/calendar\/v3\/calendars\/primary\/events\/(.+)$/);
    if (googleItem) {
      const id = decodeURIComponent(googleItem[1]);
      if (method === 'DELETE') return google.delete(id) ? reply(204) : reply(410, { error: 'gone' });
      google.set(id, { ...google.get(id), ...body });
      return reply(200, google.get(id));
    }

    if (pathname === '/v1.0/me/calendarView') return reply(200, { value: [...ms.values()] });

    if (pathname === '/v1.0/me/events') {
      const id = `m${++seq}`;
      ms.set(id, { id, iCalUId: id, ...body });
      return reply(200, ms.get(id));
    }

    const msItem = pathname.match(/^\/v1\.0\/me\/events\/(.+)$/);
    if (msItem) {
      const id = decodeURIComponent(msItem[1]);
      if (method === 'DELETE') return ms.delete(id) ? reply(204) : reply(404, { error: 'notFound' });
      ms.set(id, { ...ms.get(id), ...body });
      return reply(200, ms.get(id));
    }

    throw new Error(`Nieobsluzone w atrapie: ${method} ${pathname}`);
  }

  return {
    fetchImpl,
    google,
    ms,
    addGoogle(id, over = {}) {
      google.set(id, {
        id,
        iCalUID: `${id}@google.com`,
        summary: 'Spotkanie w Google',
        start: { dateTime: '2026-08-03T09:00:00Z' },
        end: { dateTime: '2026-08-03T10:00:00Z' },
        ...over,
      });
    },
    addMs(id, over = {}) {
      ms.set(id, {
        id,
        iCalUId: id,
        subject: 'Spotkanie w M365',
        start: { dateTime: '2026-08-04T13:00:00.0000000' },
        end: { dateTime: '2026-08-04T14:00:00.0000000' },
        ...over,
      });
    },
  };
}

const silent = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

function harness(envOver = {}) {
  const api = fakeApi();
  const cfg = loadConfig({
    GOOGLE_CLIENT_ID: 'gid',
    GOOGLE_CLIENT_SECRET: 'gsecret',
    GOOGLE_REFRESH_TOKEN: 'gtoken',
    MS_CLIENT_ID: 'mid',
    MS_REFRESH_TOKEN: 'mtoken',
    TOKEN_STORE: '',
    ...envOver,
  });
  const { google, graph } = createCalendars({
    cfg,
    log: silent,
    http: createHttpClient({ fetchImpl: api.fetchImpl, retries: 0, log: silent }),
  });
  return { api, cfg, run: () => runOnce({ google, graph, cfg, log: silent, now: () => new Date('2026-08-03T00:00:00Z') }) };
}

const copies = (map) => [...map.values()].filter((e) => readMarker(e.description ?? e.body?.content));
const natives = (map) => [...map.values()].filter((e) => !readMarker(e.description ?? e.body?.content));

test('zdarzenie z Google laduje w M365 jako blok zajetosci', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1', { summary: 'Rozmowa o podwyzce' });

  await run();

  const [copy] = copies(api.ms);
  assert.ok(copy, 'kopia musi powstac po stronie M365');
  assert.equal(copy.subject, 'Zajete', 'tytul nie moze wyciec na druga strone');
  assert.equal(copy.showAs, 'busy');
  assert.equal(copy.sensitivity, 'private');
  assert.equal(copy.isReminderOn, false);
  assert.deepEqual(copy.start, { dateTime: '2026-08-03T09:00:00.000', timeZone: 'UTC' });
});

test('drugi przebieg nie duplikuje niczego', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  api.addMs('src-2');

  await run();
  assert.equal(api.google.size, 2);
  assert.equal(api.ms.size, 2);

  const second = await run();

  assert.equal(api.google.size, 2, 'kopia utworzona wczesniej musi zostac rozpoznana, nie utworzona ponownie');
  assert.equal(api.ms.size, 2);
  assert.deepEqual(
    [second.g2o.created, second.g2o.updated, second.g2o.deleted],
    [0, 0, 0],
    'ustabilizowany stan nie generuje zadnych operacji',
  );
  assert.deepEqual([second.o2g.created, second.o2g.updated, second.o2g.deleted], [0, 0, 0]);
});

test('kopie nie mnoza sie przez kolejne przebiegi', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  api.addMs('src-2');

  for (let i = 0; i < 4; i++) await run();

  assert.equal(copies(api.google).length, 1);
  assert.equal(copies(api.ms).length, 1);
  assert.equal(natives(api.google).length, 1, 'zdarzenia zrodlowe pozostaja nietkniete');
  assert.equal(natives(api.ms).length, 1);
});

test('przesuniecie zdarzenia przenosi kopie', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  await run();

  api.addGoogle('src-1', {
    start: { dateTime: '2026-08-05T15:00:00Z' },
    end: { dateTime: '2026-08-05T16:00:00Z' },
  });
  await run();

  const found = copies(api.ms);
  assert.equal(found.length, 1, 'stara kopia znika razem z pojawieniem sie nowej');
  assert.equal(found[0].start.dateTime, '2026-08-05T15:00:00.000');
});

test('skrocenie zdarzenia laduje istniejaca kopie', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  await run();
  const before = copies(api.ms)[0].id;

  api.addGoogle('src-1', {
    start: { dateTime: '2026-08-03T09:00:00Z' },
    end: { dateTime: '2026-08-03T09:30:00Z' },
  });
  const result = await run();

  const [copy] = copies(api.ms);
  assert.equal(copy.id, before, 'ten sam start to ten sam klucz - kopia jest latana w miejscu');
  assert.equal(copy.end.dateTime, '2026-08-03T09:30:00.000');
  assert.equal(result.g2o.updated, 1);
  assert.equal(result.g2o.created, 0);
});

test('skasowane zrodlo zabiera ze soba kopie', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  api.addGoogle('src-2', {
    summary: 'Zostaje',
    start: { dateTime: '2026-08-06T09:00:00Z' },
    end: { dateTime: '2026-08-06T10:00:00Z' },
  });
  await run();
  assert.equal(copies(api.ms).length, 2);

  api.google.delete('src-1');
  await run();

  const left = copies(api.ms);
  assert.equal(left.length, 1, 'osierocona kopia znika, druga zostaje');
  assert.equal(left[0].start.dateTime, '2026-08-06T09:00:00.000');
});

test('calkowicie puste zrodlo wstrzymuje kasowanie zamiast czyscic druga strone', async () => {
  // Pusty kalendarz zrodlowy jest nieodrozninalny od bledu konfiguracji albo
  // pustej odpowiedzi API, wiec bezpiecznik traktuje go jak podejrzany.
  const { api, run } = harness();
  api.addGoogle('src-1');
  await run();

  api.google.clear();
  const result = await run();

  assert.equal(copies(api.ms).length, 1);
  assert.match(result.blocked[0], /0 zdarzen/);
});

test('zmiana terminu na wolny kasuje kopie', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  await run();

  api.addGoogle('src-1', { transparency: 'transparent' });
  await run();

  assert.equal(copies(api.ms).length, 0, '"wolne" po stronie zrodla nie ma blokowac terminu po drugiej');
});

test('DIRECTIONS=g2o nie tworzy niczego po stronie Google', async () => {
  const { api, run } = harness({ DIRECTIONS: 'g2o' });
  api.addGoogle('src-1');
  api.addMs('src-2');

  await run();

  assert.equal(copies(api.ms).length, 1);
  assert.equal(copies(api.google).length, 0);
});

test('dry-run nie zapisuje niczego', async () => {
  const { api, run } = harness({ DRY_RUN: 'true' });
  api.addGoogle('src-1');
  api.addMs('src-2');

  await run();

  assert.equal(api.google.size, 1);
  assert.equal(api.ms.size, 1);
});

test('bezpiecznik ratuje przed masowym kasowaniem, gdy zrodlo znika', async () => {
  const { api, run } = harness({ MAX_DELETES_PER_RUN: '5' });
  for (let i = 0; i < 8; i++) {
    api.addGoogle(`src-${i}`, {
      start: { dateTime: `2026-08-0${i + 1}T09:00:00Z` },
      end: { dateTime: `2026-08-0${i + 1}T10:00:00Z` },
    });
  }
  await run();
  assert.equal(copies(api.ms).length, 8);

  api.google.clear(); // np. zly GOOGLE_CALENDAR_ID albo pusta odpowiedz API
  const result = await run();

  assert.equal(copies(api.ms).length, 8, 'kopie przezywaja podejrzanie pusta odpowiedz zrodla');
  assert.match(result.blocked[0], /0 zdarzen/);
});
