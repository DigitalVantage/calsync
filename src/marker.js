/**
 * The copy marker - the only carrier of state in the whole system.
 *
 * Every copy holds `[dvsync1:<source-key>:<content-hash>]` in its description.
 * The full state is rebuilt from it on every run: what has been copied, what
 * needs updating and what has been orphaned. There is no database and no state
 * file - the container can be deleted or moved to another host with no
 * consequences.
 *
 * The marker also solves the feedback loop: an event carrying a marker is never
 * copied back.
 *
 * The cost of that design is that the marker sits in a field the user can edit,
 * and the mapping "carries a marker" -> "is a calsync copy" is trusted in both
 * directions. Strip it and the copy is orphaned: a replacement is created and
 * the leftover, now indistinguishable from a real event, starts syncing back.
 * Duplicate a copy in the calendar UI and the duplicate inherits the marker,
 * so the next pass adopts it and deletes it as a stray. Moving the marker to a
 * field the UI does not copy (Google `extendedProperties.private`, Graph
 * `singleValueExtendedProperties`) is the real fix and is on the roadmap - it
 * needs a marker version bump, so see the note in CONTRIBUTING.md first.
 */

import crypto from 'node:crypto';

export const MARK = 'dvsync1';

const MARK_RE = new RegExp(`\\[${MARK}:([a-z0-9]+):([a-f0-9]+)\\]`, 'i');

/** Source-side prefix inside the key - tells copies apart by direction. */
export const SIDE_PREFIX = { google: 'g', ms: 'm' };

export function makeMarker(key, hash) {
  return `[${MARK}:${key}:${hash}]`;
}

export function readMarker(text) {
  const m = String(text ?? '').match(MARK_RE);
  return m ? { key: m[1].toLowerCase(), hash: m[2].toLowerCase() } : null;
}

/**
 * The source key - stable across runs and independent of internal IDs.
 *
 * The start time is part of the key on purpose. Google (`singleEvents=true`)
 * and Graph (`calendarView`) both return ready instances of a recurring series,
 * but every instance shares the same iCalUID. Without the start, a whole series
 * would collapse into a single key and only one copy would survive.
 *
 * The consequence: moving an event changes its key, so the copy is deleted and
 * recreated instead of being patched. Copies carry no content, so nothing is
 * lost in the process.
 */
export function sourceKey(side, uid, startIso) {
  const prefix = SIDE_PREFIX[side];
  if (!prefix) throw new Error(`Unknown source side: ${side}`);
  const h = crypto.createHash('sha1').update(`${uid}|${startIso}`).digest('hex');
  return prefix + h.slice(0, 16);
}

/** A changed hash means the copy has drifted from its source and needs updating. */
export function contentHash(title, start, end) {
  return crypto.createHash('sha1').update(`${title}|${start}|${end}`).digest('hex').slice(0, 10);
}
