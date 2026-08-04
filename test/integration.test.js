import test from 'node:test';
import assert from 'node:assert/strict';

import { createCalendars } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createHttpClient } from '../src/http.js';
import { readMarker } from '../src/marker.js';
import { runOnce } from '../src/sync.js';

/**
 * Two in-memory calendars speaking the response shapes of the real APIs. The
 * test walks the full path: URL construction, tokens, normalization,
 * serialization and reading the marker back off a copy it created itself.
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

test('a Google event lands in M365 as a busy block', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1', { summary: 'Rozmowa o podwyzce' });

  await run();

  const [copy] = copies(api.ms);
  assert.ok(copy, 'a copy must appear on the M365 side');
  assert.equal(copy.subject, 'Zajete', 'the title must not leak to the other side');
  assert.equal(copy.showAs, 'busy');
  assert.equal(copy.sensitivity, 'private');
  assert.equal(copy.isReminderOn, false);
  assert.deepEqual(copy.start, { dateTime: '2026-08-03T09:00:00.000', timeZone: 'UTC' });
});

test('a second pass duplicates nothing', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  api.addMs('src-2');

  await run();
  assert.equal(api.google.size, 2);
  assert.equal(api.ms.size, 2);

  const second = await run();

  assert.equal(api.google.size, 2, 'a copy created earlier must be recognized, not created again');
  assert.equal(api.ms.size, 2);
  assert.deepEqual(
    [second.g2o.created, second.g2o.updated, second.g2o.deleted],
    [0, 0, 0],
    'a settled state produces no operations at all',
  );
  assert.deepEqual([second.o2g.created, second.o2g.updated, second.o2g.deleted], [0, 0, 0]);
});

test('copies do not multiply across passes', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  api.addMs('src-2');

  for (let i = 0; i < 4; i++) await run();

  assert.equal(copies(api.google).length, 1);
  assert.equal(copies(api.ms).length, 1);
  assert.equal(natives(api.google).length, 1, 'source events stay untouched');
  assert.equal(natives(api.ms).length, 1);
});

test('moving an event moves its copy', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  await run();

  api.addGoogle('src-1', {
    start: { dateTime: '2026-08-05T15:00:00Z' },
    end: { dateTime: '2026-08-05T16:00:00Z' },
  });
  await run();

  const found = copies(api.ms);
  assert.equal(found.length, 1, 'the old copy disappears as the new one shows up');
  assert.equal(found[0].start.dateTime, '2026-08-05T15:00:00.000');
});

test('shortening an event patches the existing copy', async () => {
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
  assert.equal(copy.id, before, 'the same start means the same key - the copy is patched in place');
  assert.equal(copy.end.dateTime, '2026-08-03T09:30:00.000');
  assert.equal(result.g2o.updated, 1);
  assert.equal(result.g2o.created, 0);
});

test('a deleted source takes its copy with it', async () => {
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
  assert.equal(left.length, 1, 'the orphaned copy goes, the other one stays');
  assert.equal(left[0].start.dateTime, '2026-08-06T09:00:00.000');
});

test('a completely empty source holds back deletions instead of wiping the other side', async () => {
  // An empty source calendar is indistinguishable from a configuration error
  // or an empty API response, so the guard treats it as suspicious.
  const { api, run } = harness();
  api.addGoogle('src-1');
  await run();

  api.google.clear();
  const result = await run();

  assert.equal(copies(api.ms).length, 1);
  assert.match(result.blocked[0], /0 events/);
});

test('flipping a slot to free deletes the copy', async () => {
  const { api, run } = harness();
  api.addGoogle('src-1');
  await run();

  api.addGoogle('src-1', { transparency: 'transparent' });
  await run();

  assert.equal(copies(api.ms).length, 0, '"free" on the source side must not block a slot on the other');
});

test('DIRECTIONS=g2o creates nothing on the Google side', async () => {
  const { api, run } = harness({ DIRECTIONS: 'g2o' });
  api.addGoogle('src-1');
  api.addMs('src-2');

  await run();

  assert.equal(copies(api.ms).length, 1);
  assert.equal(copies(api.google).length, 0);
});

test('dry run writes nothing', async () => {
  const { api, run } = harness({ DRY_RUN: 'true' });
  api.addGoogle('src-1');
  api.addMs('src-2');

  await run();

  assert.equal(api.google.size, 1);
  assert.equal(api.ms.size, 1);
});

test('the guard saves us from mass deletion when the source disappears', async () => {
  const { api, run } = harness({ MAX_DELETES_PER_RUN: '5' });
  for (let i = 0; i < 8; i++) {
    api.addGoogle(`src-${i}`, {
      start: { dateTime: `2026-08-0${i + 1}T09:00:00Z` },
      end: { dateTime: `2026-08-0${i + 1}T10:00:00Z` },
    });
  }
  await run();
  assert.equal(copies(api.ms).length, 8);

  api.google.clear(); // e.g. a wrong GOOGLE_CALENDAR_ID or an empty API response
  const result = await run();

  assert.equal(copies(api.ms).length, 8, 'copies survive a suspiciously empty source response');
  assert.match(result.blocked[0], /0 events/);
});
