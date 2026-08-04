/**
 * The synchronization core - it knows nothing about HTTP, tokens, or which side
 * is Google and which is Microsoft. It operates on normalized events and on a
 * calendar adapter shaped like:
 *
 *   { name, side, list(from, to), create(event, marker), patch(id, event, marker), remove(id) }
 *
 * A normalized event:
 *   { side, id, uid, title, start, end, allDay, busy, declined, marker }
 *   start/end: ISO instant for timed events, 'YYYY-MM-DD' for all-day ones
 *   (end exclusive, the way both APIs do it).
 */

import { SIDE_PREFIX, contentHash, makeMarker, sourceKey } from './marker.js';

const DAY_MS = 86_400_000;

/** Whether a source event is eligible for copying at all. */
export function isEligible(ev, cfg) {
  if (ev.marker) return false; // already a copy - we never copy copies
  if (ev.declined) return false; // a declined invitation does not block the slot
  if (!ev.busy) return false; // "free" does not block the slot
  if (ev.allDay && cfg.skipAllDay) return false;
  return true;
}

/**
 * The plan for one direction. A pure function - it performs no operations, so a
 * test can inspect the decisions without touching the network.
 */
export function planDirection({ srcEvents, dstEvents, srcSide, cfg }) {
  const prefix = SIDE_PREFIX[srcSide];
  if (!prefix) throw new Error(`Unknown source side: ${srcSide}`);

  // Source events eligible for copying, keyed by source key.
  const wanted = new Map();
  for (const ev of srcEvents) {
    if (!isEligible(ev, cfg)) continue;
    wanted.set(sourceKey(srcSide, ev.uid, ev.start), ev);
  }

  // Copies that already exist on the destination side. Filtering by prefix:
  // copies of the opposite direction, which may live on the same calendar, are
  // none of our business in this pass.
  //
  // Two copies can end up carrying the same source key when two passes race -
  // two containers pointed at one mailbox, most realistically. Keyed by marker
  // alone the second would simply shadow the first in the map, and a shadowed
  // copy is invisible to the deletion pass below: it would survive forever.
  // So keep one and hand the rest over as orphans. The winner is picked by id
  // rather than by arrival order, so that two racing passes agree on which copy
  // stays instead of each deleting the other's.
  const existing = new Map();
  const duplicates = [];
  for (const ev of dstEvents) {
    if (!ev.marker?.key.startsWith(prefix)) continue;
    const seen = existing.get(ev.marker.key);
    if (!seen) {
      existing.set(ev.marker.key, ev);
      continue;
    }
    const [survivor, extra] = seen.id <= ev.id ? [seen, ev] : [ev, seen];
    existing.set(ev.marker.key, survivor);
    duplicates.push(extra);
  }

  // Native events on the destination side - when both addresses are invited to
  // the same meeting the iCalUID is shared and a copy would be a duplicate.
  // The key includes the start because a whole series shares one UID.
  const native = new Set(
    dstEvents.filter((e) => !e.marker).map((e) => `${e.uid}|${e.start}`),
  );

  const creates = [];
  const updates = [];
  const keep = new Set();
  let skipped = 0;

  for (const [key, ev] of wanted) {
    if (native.has(`${ev.uid}|${ev.start}`)) {
      // The slot is already blocked natively. No copy needed, and if one is left
      // over from an earlier pass it falls through to the deletions below.
      skipped++;
      continue;
    }
    keep.add(key);

    const title = cfg.copyTitles ? ev.title : cfg.busyTitle;
    const hash = contentHash(title, ev.start, ev.end);
    const marker = makeMarker(key, hash);
    const copy = existing.get(key);
    const event = { ...ev, title };

    if (!copy) creates.push({ key, event, marker });
    else if (copy.marker.hash !== hash) updates.push({ key, id: copy.id, event, marker });
  }

  // Orphaned copies: the source is gone, has been moved, stopped being eligible,
  // is now covered by a native event, or is a duplicate of a copy we keep.
  const deletes = [...duplicates];
  for (const [key, copy] of existing) {
    if (!keep.has(key)) deletes.push(copy);
  }

  return { creates, updates, deletes, skipped };
}

/**
 * Safety catch against mass deletion. A token error, a wrong GOOGLE_CALENDAR_ID
 * or an empty API response all look identical to "the user deleted everything"
 * from the plan's point of view - and undoing that by hand is painful.
 *
 * Returns the reason for holding back, or null.
 */
export function guardDeletes(plan, { srcEventCount, maxDeletes }) {
  if (plan.deletes.length === 0) return null;
  if (maxDeletes === 0) return null; // explicitly opting out of the guard
  if (srcEventCount === 0) {
    return `the source returned 0 events while the plan deletes ${plan.deletes.length} copies`;
  }
  if (plan.deletes.length > maxDeletes) {
    return `${plan.deletes.length} copies to delete exceeds the limit MAX_DELETES_PER_RUN=${maxDeletes}`;
  }
  return null;
}

const describe = (ev) => `${ev.start} ${ev.title}`;

/** Executing the plan in one direction. Returns operation counters. */
export async function syncDirection({ label, srcEvents, dstEvents, srcSide, dest, cfg, log }) {
  const plan = planDirection({ srcEvents, dstEvents, srcSide, cfg });
  const stats = { created: 0, updated: 0, deleted: 0, skipped: plan.skipped, blocked: null };

  for (const { event, marker } of plan.creates) {
    log.info(`${label} + ${describe(event)}`);
    if (!cfg.dryRun) await dest.create(event, marker);
    stats.created++;
  }

  for (const { id, event, marker } of plan.updates) {
    log.info(`${label} ~ ${describe(event)}`);
    if (!cfg.dryRun) await dest.patch(id, event, marker);
    stats.updated++;
  }

  const blocked = guardDeletes(plan, {
    srcEventCount: srcEvents.length,
    maxDeletes: cfg.maxDeletesPerRun,
  });
  if (blocked) {
    stats.blocked = blocked;
    log.error(`${label} DELETIONS HELD BACK: ${blocked}.`);
    log.error(`${label} Check the configuration. If the change was intended, raise MAX_DELETES_PER_RUN or set it to 0.`);
    return stats;
  }

  for (const copy of plan.deletes) {
    log.info(`${label} - ${describe(copy)}`);
    if (!cfg.dryRun) await dest.remove(copy.id);
    stats.deleted++;
  }

  return stats;
}

const summary = (s) =>
  `created ${s.created}, updated ${s.updated}, deleted ${s.deleted}, skipped ${s.skipped}`;

/**
 * One full pass. Both calendars are read once, up front - copies created in the
 * first direction are not visible in the second one's snapshot, so there is no
 * chance of an immediate echo.
 */
export async function runOnce({ google, graph, cfg, log, now = () => new Date() }) {
  const t = now();
  const from = new Date(t.getTime() - cfg.windowPastDays * DAY_MS);
  const to = new Date(t.getTime() + cfg.windowFutureDays * DAY_MS);

  const [gEvents, mEvents] = await Promise.all([google.list(from, to), graph.list(from, to)]);
  log.info(
    `Window ${from.toISOString().slice(0, 10)}..${to.toISOString().slice(0, 10)} | ` +
      `Google: ${gEvents.length}, M365: ${mEvents.length}${cfg.dryRun ? ' [DRY RUN]' : ''}`,
  );

  const result = { g2o: null, o2g: null, blocked: [] };

  if (cfg.directions !== 'o2g') {
    result.g2o = await syncDirection({
      label: '[G->O]',
      srcEvents: gEvents,
      dstEvents: mEvents,
      srcSide: 'google',
      dest: graph,
      cfg,
      log,
    });
    log.info(`[G->O] ${summary(result.g2o)}`);
    if (result.g2o.blocked) result.blocked.push(`G->O: ${result.g2o.blocked}`);
  }

  if (cfg.directions !== 'g2o') {
    result.o2g = await syncDirection({
      label: '[O->G]',
      srcEvents: mEvents,
      dstEvents: gEvents,
      srcSide: 'ms',
      dest: google,
      cfg,
      log,
    });
    log.info(`[O->G] ${summary(result.o2g)}`);
    if (result.o2g.blocked) result.blocked.push(`O->G: ${result.o2g.blocked}`);
  }

  return result;
}
