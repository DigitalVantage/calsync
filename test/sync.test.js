import test from 'node:test';
import assert from 'node:assert/strict';

import { contentHash, makeMarker, readMarker, sourceKey } from '../src/marker.js';
import { guardDeletes, isEligible, planDirection, runOnce, syncDirection } from '../src/sync.js';

const cfg = {
  copyTitles: false,
  busyTitle: 'Zajete',
  skipAllDay: true,
  dryRun: false,
  directions: 'both',
  windowPastDays: 7,
  windowFutureDays: 180,
  maxDeletesPerRun: 25,
};

let seq = 0;
function event(over = {}) {
  const id = `id-${++seq}`;
  return {
    side: 'google',
    id,
    uid: `${id}@example.com`,
    title: 'Spotkanie',
    start: '2026-08-03T09:00:00.000Z',
    end: '2026-08-03T10:00:00.000Z',
    allDay: false,
    busy: true,
    declined: false,
    marker: null,
    ...over,
  };
}

/** Kopia tak, jak zobaczylby ja adapter po stronie docelowej. */
function copyOf(src, { side = 'ms', title = cfg.busyTitle, start, end } = {}) {
  const s = start ?? src.start;
  const e = end ?? src.end;
  const key = sourceKey(src.side, src.uid, src.start);
  const marker = makeMarker(key, contentHash(title, s, e));
  return { ...event({ side, title, start: s, end: e }), marker: readMarker(marker) };
}

function fakeCalendar(events = []) {
  const calls = { create: [], patch: [], remove: [] };
  return {
    name: 'fake',
    calls,
    list: async () => events,
    create: async (ev, marker) => calls.create.push({ ev, marker }),
    patch: async (id, ev, marker) => calls.patch.push({ id, ev, marker }),
    remove: async (id) => calls.remove.push(id),
  };
}

const silent = { error: () => {}, warn: () => {}, info: () => {}, debug: () => {} };

test('isEligible odsiewa to, co nie blokuje terminu', () => {
  assert.equal(isEligible(event(), cfg), true);
  assert.equal(isEligible(event({ marker: { key: 'g1', hash: 'a' } }), cfg), false);
  assert.equal(isEligible(event({ declined: true }), cfg), false);
  assert.equal(isEligible(event({ busy: false }), cfg), false);
  assert.equal(isEligible(event({ allDay: true }), cfg), false);
  assert.equal(isEligible(event({ allDay: true }), { ...cfg, skipAllDay: false }), true);
});

test('nowe zdarzenie tworzy kopie z tytulem zastepczym', () => {
  const src = event();
  const plan = planDirection({ srcEvents: [src], dstEvents: [], srcSide: 'google', cfg });

  assert.equal(plan.creates.length, 1);
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.deletes.length, 0);
  assert.equal(plan.creates[0].event.title, 'Zajete');
  assert.equal(plan.creates[0].event.start, src.start);
  assert.match(plan.creates[0].marker, /^\[dvsync1:g[0-9a-f]{16}:[0-9a-f]{10}\]$/);
});

test('COPY_TITLES=true przenosi oryginalny tytul', () => {
  const plan = planDirection({
    srcEvents: [event({ title: 'Rozmowa kwalifikacyjna' })],
    dstEvents: [],
    srcSide: 'google',
    cfg: { ...cfg, copyTitles: true },
  });
  assert.equal(plan.creates[0].event.title, 'Rozmowa kwalifikacyjna');
});

test('drugi przebieg bez zmian nic nie robi', () => {
  const src = event();
  const plan = planDirection({
    srcEvents: [src],
    dstEvents: [copyOf(src)],
    srcSide: 'google',
    cfg,
  });
  assert.deepEqual(
    [plan.creates.length, plan.updates.length, plan.deletes.length],
    [0, 0, 0],
    'stabilnosc miedzy przebiegami to caly sens znacznika',
  );
});

test('kopia nigdy nie wraca do zrodla - brak petli', () => {
  // Kopia lezaca po stronie MS jest zrodlem w kierunku O->G.
  const src = event();
  const copy = copyOf(src);
  const plan = planDirection({ srcEvents: [copy], dstEvents: [src], srcSide: 'ms', cfg });
  assert.deepEqual([plan.creates.length, plan.updates.length, plan.deletes.length], [0, 0, 0]);
});

test('zmiana konca zdarzenia laduje kopie zamiast tworzyc nowa', () => {
  const src = event();
  const stale = copyOf(src, { end: '2026-08-03T11:00:00.000Z' });
  const plan = planDirection({ srcEvents: [src], dstEvents: [stale], srcSide: 'google', cfg });

  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].id, stale.id);
  assert.equal(plan.updates[0].event.end, src.end);
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.deletes.length, 0);
});

test('przesuniecie zdarzenia kasuje stara kopie i tworzy nowa', () => {
  const before = event();
  const after = { ...before, start: '2026-08-04T09:00:00.000Z', end: '2026-08-04T10:00:00.000Z' };
  const plan = planDirection({
    srcEvents: [after],
    dstEvents: [copyOf(before)],
    srcSide: 'google',
    cfg,
  });
  assert.equal(plan.creates.length, 1);
  assert.equal(plan.creates[0].event.start, after.start);
  assert.equal(plan.deletes.length, 1);
});

test('znikniecie zrodla osierocone kopie kasuje', () => {
  const src = event();
  const plan = planDirection({ srcEvents: [], dstEvents: [copyOf(src)], srcSide: 'google', cfg });
  assert.equal(plan.deletes.length, 1);
});

test('spotkanie widoczne natywnie po obu stronach nie jest duplikowane', () => {
  const src = event({ uid: 'wspolny@example.com' });
  const nativeTwin = event({ side: 'ms', uid: 'wspolny@example.com', title: 'To samo spotkanie' });
  const plan = planDirection({ srcEvents: [src], dstEvents: [nativeTwin], srcSide: 'google', cfg });

  assert.equal(plan.creates.length, 0);
  assert.equal(plan.skipped, 1);
});

test('kopia staje sie zbedna, gdy spotkanie pojawi sie natywnie po drugiej stronie', () => {
  const src = event({ uid: 'wspolny@example.com' });
  const nativeTwin = event({ side: 'ms', uid: 'wspolny@example.com' });
  const plan = planDirection({
    srcEvents: [src],
    dstEvents: [nativeTwin, copyOf(src)],
    srcSide: 'google',
    cfg,
  });
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.deletes.length, 1, 'nadmiarowa kopia musi zniknac, inaczej zostaje na zawsze');
});

test('kierunek patrzy tylko na wlasne kopie', () => {
  // Na kalendarzu docelowym leza rowniez kopie przeciwnego kierunku (prefiks 'm').
  const foreign = { ...event({ side: 'ms' }), marker: { key: 'm0123456789abcdef', hash: 'aabbccddee' } };
  const plan = planDirection({ srcEvents: [], dstEvents: [foreign], srcSide: 'google', cfg });
  assert.equal(plan.deletes.length, 0);
});

test('bezpiecznik zatrzymuje masowe kasowanie', () => {
  const many = { creates: [], updates: [], deletes: Array.from({ length: 30 }, () => ({})) };
  assert.match(guardDeletes(many, { srcEventCount: 50, maxDeletes: 25 }), /exceeds the limit/);
  assert.equal(guardDeletes(many, { srcEventCount: 50, maxDeletes: 0 }), null, '0 = bez limitu');

  const few = { creates: [], updates: [], deletes: [{}] };
  assert.equal(guardDeletes(few, { srcEventCount: 50, maxDeletes: 25 }), null);
  assert.match(
    guardDeletes(few, { srcEventCount: 0, maxDeletes: 25 }),
    /0 events/,
    'puste zrodlo to zwykle blad konfiguracji, nie pusty kalendarz',
  );
});

test('wstrzymane kasowanie nie blokuje tworzenia kopii', async () => {
  const src = event();
  const orphans = Array.from({ length: 30 }, () => copyOf(event()));
  const dest = fakeCalendar();

  const stats = await syncDirection({
    label: '[G->O]',
    srcEvents: [src],
    dstEvents: orphans,
    srcSide: 'google',
    dest,
    cfg: { ...cfg, maxDeletesPerRun: 5 },
    log: silent,
  });

  assert.equal(stats.created, 1);
  assert.equal(stats.deleted, 0);
  assert.match(stats.blocked, /exceeds the limit/);
  assert.equal(dest.calls.remove.length, 0);
});

test('dry-run planuje, ale nie dotyka kalendarza', async () => {
  const dest = fakeCalendar();
  const stats = await syncDirection({
    label: '[G->O]',
    srcEvents: [event()],
    dstEvents: [],
    srcSide: 'google',
    dest,
    cfg: { ...cfg, dryRun: true },
    log: silent,
  });

  assert.equal(stats.created, 1);
  assert.deepEqual([dest.calls.create.length, dest.calls.patch.length, dest.calls.remove.length], [0, 0, 0]);
});

test('runOnce synchronizuje w obie strony', async () => {
  const gEvent = event({ side: 'google' });
  const mEvent = event({ side: 'ms' });
  const google = fakeCalendar([gEvent]);
  const graph = fakeCalendar([mEvent]);

  const result = await runOnce({ google, graph, cfg, log: silent });

  assert.equal(result.g2o.created, 1);
  assert.equal(result.o2g.created, 1);
  assert.equal(graph.calls.create.length, 1, 'kopia zdarzenia Google trafia do M365');
  assert.equal(google.calls.create.length, 1, 'kopia zdarzenia M365 trafia do Google');
  assert.deepEqual(result.blocked, []);
});

test('DIRECTIONS ogranicza przebieg do jednego kierunku', async () => {
  const google = fakeCalendar([event({ side: 'google' })]);
  const graph = fakeCalendar([event({ side: 'ms' })]);

  const result = await runOnce({ google, graph, cfg: { ...cfg, directions: 'g2o' }, log: silent });

  assert.equal(result.o2g, null);
  assert.equal(graph.calls.create.length, 1);
  assert.equal(google.calls.create.length, 0);
});

test('runOnce liczy okno wzgledem podanego czasu', async () => {
  const seen = [];
  const cal = { name: 'x', list: async (from, to) => (seen.push([from, to]), []) };
  const now = new Date('2026-08-03T12:00:00.000Z');

  await runOnce({ google: cal, graph: cal, cfg, log: silent, now: () => now });

  const [from, to] = seen[0];
  assert.equal(from.toISOString(), '2026-07-27T12:00:00.000Z');
  assert.equal(to.toISOString(), '2027-01-30T12:00:00.000Z');
});
