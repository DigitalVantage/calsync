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

/** A copy exactly as the destination-side adapter would report it. */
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

test('isEligible filters out whatever does not block a slot', () => {
  assert.equal(isEligible(event(), cfg), true);
  assert.equal(isEligible(event({ marker: { key: 'g1', hash: 'a' } }), cfg), false);
  assert.equal(isEligible(event({ declined: true }), cfg), false);
  assert.equal(isEligible(event({ busy: false }), cfg), false);
  assert.equal(isEligible(event({ allDay: true }), cfg), false);
  assert.equal(isEligible(event({ allDay: true }), { ...cfg, skipAllDay: false }), true);
});

test('a new event creates a copy with the placeholder title', () => {
  const src = event();
  const plan = planDirection({ srcEvents: [src], dstEvents: [], srcSide: 'google', cfg });

  assert.equal(plan.creates.length, 1);
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.deletes.length, 0);
  assert.equal(plan.creates[0].event.title, 'Zajete');
  assert.equal(plan.creates[0].event.start, src.start);
  assert.match(plan.creates[0].marker, /^\[dvsync1:g[0-9a-f]{16}:[0-9a-f]{10}\]$/);
});

test('COPY_TITLES=true carries the original title over', () => {
  const plan = planDirection({
    srcEvents: [event({ title: 'Rozmowa kwalifikacyjna' })],
    dstEvents: [],
    srcSide: 'google',
    cfg: { ...cfg, copyTitles: true },
  });
  assert.equal(plan.creates[0].event.title, 'Rozmowa kwalifikacyjna');
});

test('a second pass with no changes does nothing', () => {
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

test('a copy never travels back to the source - no loop', () => {
  // A copy sitting on the MS side is a source in the O->G direction.
  const src = event();
  const copy = copyOf(src);
  const plan = planDirection({ srcEvents: [copy], dstEvents: [src], srcSide: 'ms', cfg });
  assert.deepEqual([plan.creates.length, plan.updates.length, plan.deletes.length], [0, 0, 0]);
});

test('changing the end time patches the copy instead of creating a new one', () => {
  const src = event();
  const stale = copyOf(src, { end: '2026-08-03T11:00:00.000Z' });
  const plan = planDirection({ srcEvents: [src], dstEvents: [stale], srcSide: 'google', cfg });

  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].id, stale.id);
  assert.equal(plan.updates[0].event.end, src.end);
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.deletes.length, 0);
});

test('moving an event deletes the old copy and creates a new one', () => {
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

test('a vanished source gets its orphaned copies deleted', () => {
  const src = event();
  const plan = planDirection({ srcEvents: [], dstEvents: [copyOf(src)], srcSide: 'google', cfg });
  assert.equal(plan.deletes.length, 1);
});

test('a meeting visible natively on both sides is not duplicated', () => {
  const src = event({ uid: 'wspolny@example.com' });
  const nativeTwin = event({ side: 'ms', uid: 'wspolny@example.com', title: 'To samo spotkanie' });
  const plan = planDirection({ srcEvents: [src], dstEvents: [nativeTwin], srcSide: 'google', cfg });

  assert.equal(plan.creates.length, 0);
  assert.equal(plan.skipped, 1);
});

test('a copy becomes redundant once the meeting shows up natively on the other side', () => {
  const src = event({ uid: 'wspolny@example.com' });
  const nativeTwin = event({ side: 'ms', uid: 'wspolny@example.com' });
  const plan = planDirection({
    srcEvents: [src],
    dstEvents: [nativeTwin, copyOf(src)],
    srcSide: 'google',
    cfg,
  });
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.deletes.length, 1, 'the redundant copy must go, otherwise it stays forever');
});

test('a direction only looks at its own copies', () => {
  // The destination calendar also holds copies of the opposite direction (prefix 'm').
  const foreign = { ...event({ side: 'ms' }), marker: { key: 'm0123456789abcdef', hash: 'aabbccddee' } };
  const plan = planDirection({ srcEvents: [], dstEvents: [foreign], srcSide: 'google', cfg });
  assert.equal(plan.deletes.length, 0);
});

test('two copies sharing a source key leave exactly one behind', () => {
  // How this happens in practice: two containers pointed at the same mailbox
  // create the copy in the same second, each blind to the other.
  const src = event();
  const [a, b] = [copyOf(src), copyOf(src)];

  const plan = planDirection({ srcEvents: [src], dstEvents: [a, b], srcSide: 'google', cfg });

  assert.equal(plan.creates.length, 0);
  assert.equal(plan.deletes.length, 1, 'the shadowed copy is invisible to the planner and would survive forever');
  assert.ok([a.id, b.id].includes(plan.deletes[0].id));
});

test('racing passes agree on which duplicate survives', () => {
  const src = event();
  const [a, b] = [copyOf(src), copyOf(src)];

  // Two containers may well receive the same two copies in opposite order.
  const one = planDirection({ srcEvents: [src], dstEvents: [a, b], srcSide: 'google', cfg });
  const two = planDirection({ srcEvents: [src], dstEvents: [b, a], srcSide: 'google', cfg });

  assert.equal(
    one.deletes[0].id,
    two.deletes[0].id,
    'otherwise each pass deletes the copy the other kept and both disappear',
  );
});

test('three copies of one source collapse to one', () => {
  const src = event();
  const copies = [copyOf(src), copyOf(src), copyOf(src)];

  const plan = planDirection({ srcEvents: [src], dstEvents: copies, srcSide: 'google', cfg });

  assert.equal(plan.deletes.length, 2);
});

test('the surviving duplicate is patched, not the one being deleted', () => {
  const src = event();
  const [a, b] = [copyOf(src), copyOf(src)];
  const moved = { ...src, end: '2026-08-03T11:00:00.000Z' };

  const plan = planDirection({ srcEvents: [moved], dstEvents: [a, b], srcSide: 'google', cfg });

  assert.equal(plan.updates.length, 1);
  assert.equal(plan.deletes.length, 1);
  assert.notEqual(plan.updates[0].id, plan.deletes[0].id);
});

test('the guard stops mass deletion', () => {
  const many = { creates: [], updates: [], deletes: Array.from({ length: 30 }, () => ({})) };
  assert.match(guardDeletes(many, { srcEventCount: 50, maxDeletes: 25 }), /exceeds the limit/);
  assert.equal(guardDeletes(many, { srcEventCount: 50, maxDeletes: 0 }), null, '0 = no limit');

  const few = { creates: [], updates: [], deletes: [{}] };
  assert.equal(guardDeletes(few, { srcEventCount: 50, maxDeletes: 25 }), null);
  assert.match(
    guardDeletes(few, { srcEventCount: 0, maxDeletes: 25 }),
    /0 events/,
    'an empty source is usually a configuration error, not an empty calendar',
  );
});

test('held-back deletions do not block copy creation', async () => {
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

test('dry run plans but never touches the calendar', async () => {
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

test('runOnce syncs in both directions', async () => {
  const gEvent = event({ side: 'google' });
  const mEvent = event({ side: 'ms' });
  const google = fakeCalendar([gEvent]);
  const graph = fakeCalendar([mEvent]);

  const result = await runOnce({ google, graph, cfg, log: silent });

  assert.equal(result.g2o.created, 1);
  assert.equal(result.o2g.created, 1);
  assert.equal(graph.calls.create.length, 1, 'a copy of the Google event lands in M365');
  assert.equal(google.calls.create.length, 1, 'a copy of the M365 event lands in Google');
  assert.deepEqual(result.blocked, []);
});

test('DIRECTIONS narrows the pass to a single direction', async () => {
  const google = fakeCalendar([event({ side: 'google' })]);
  const graph = fakeCalendar([event({ side: 'ms' })]);

  const result = await runOnce({ google, graph, cfg: { ...cfg, directions: 'g2o' }, log: silent });

  assert.equal(result.o2g, null);
  assert.equal(graph.calls.create.length, 1);
  assert.equal(google.calls.create.length, 0);
});

test('runOnce computes the window relative to the supplied clock', async () => {
  const seen = [];
  const cal = { name: 'x', list: async (from, to) => (seen.push([from, to]), []) };
  const now = new Date('2026-08-03T12:00:00.000Z');

  await runOnce({ google: cal, graph: cal, cfg, log: silent, now: () => now });

  const [from, to] = seen[0];
  assert.equal(from.toISOString(), '2026-07-27T12:00:00.000Z');
  assert.equal(to.toISOString(), '2027-01-30T12:00:00.000Z');
});
