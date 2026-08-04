/**
 * Microsoft Graph adapter (the mailbox's default calendar).
 *
 * `calendarView` returns expanded instances of a recurring series, so - just
 * like on the Google side - the core never touches recurrence rules.
 */

import { readMarker } from './marker.js';

const BASE = 'https://graph.microsoft.com/v1.0/me';
const SELECT = 'id,iCalUId,subject,start,end,isAllDay,showAs,isCancelled,body,responseStatus';
const DAY_MS = 86_400_000;

const NOTE =
  'Copy from Google Calendar, managed by calsync. Do not edit or duplicate this event - ' +
  'the marker below is how calsync recognizes it.';

/** With the Prefer header Graph returns times with no zone marker - always UTC. */
const asUtc = (raw) => (raw.endsWith('Z') ? raw : `${raw}Z`);

/**
 * Date of an all-day event. Graph stores those as midnight in the mailbox time
 * zone, and the Prefer header converts that to UTC - for Warsaw it comes out as
 * 22:00 the previous day. Rounding to the nearest UTC midnight restores the
 * correct date for zones in the -12..+12 range.
 */
function toDateOnly(raw) {
  const t = Date.parse(asUtc(raw));
  return new Date(Math.round(t / DAY_MS) * DAY_MS).toISOString().slice(0, 10);
}

function normalize(e) {
  const allDay = Boolean(e.isAllDay);
  return {
    side: 'ms',
    id: e.id,
    uid: e.iCalUId || e.id,
    title: e.subject || '(no title)',
    start: allDay ? toDateOnly(e.start.dateTime) : new Date(asUtc(e.start.dateTime)).toISOString(),
    end: allDay ? toDateOnly(e.end.dateTime) : new Date(asUtc(e.end.dateTime)).toISOString(),
    allDay,
    busy: e.showAs !== 'free',
    declined: e.responseStatus?.response === 'declined',
    marker: readMarker(e.body?.content),
  };
}

function times(ev) {
  if (ev.allDay) {
    return {
      isAllDay: true,
      start: { dateTime: `${ev.start}T00:00:00`, timeZone: 'UTC' },
      end: { dateTime: `${ev.end}T00:00:00`, timeZone: 'UTC' },
    };
  }
  return {
    start: { dateTime: ev.start.replace('Z', ''), timeZone: 'UTC' },
    end: { dateTime: ev.end.replace('Z', ''), timeZone: 'UTC' },
  };
}

export function createGraphCalendar({ http, getToken }) {
  const collection = `${BASE}/events`;
  const single = (id) => `${collection}/${encodeURIComponent(id)}`;

  async function list(from, to) {
    const url = new URL(`${BASE}/calendarView`);
    url.searchParams.set('startDateTime', from.toISOString());
    url.searchParams.set('endDateTime', to.toISOString());
    url.searchParams.set('$select', SELECT);
    url.searchParams.set('$top', '250');

    const items = [];
    let next = url.toString();
    while (next) {
      const page = await http.json(next, {
        token: await getToken(),
        // Without this Graph returns times in the mailbox zone, and that zone can change.
        headers: { Prefer: 'outlook.timezone="UTC"' },
      });
      items.push(...(page?.value ?? []));
      next = page?.['@odata.nextLink'];
    }

    return items.filter((e) => !e.isCancelled && e.start?.dateTime && e.end?.dateTime).map(normalize);
  }

  async function create(ev, marker) {
    return http.json(collection, {
      token: await getToken(),
      method: 'POST',
      body: {
        subject: ev.title,
        body: { contentType: 'text', content: `${NOTE}\n\n${marker}` },
        ...times(ev),
        showAs: 'busy',
        isReminderOn: false,
        sensitivity: 'private',
      },
    });
  }

  async function patch(id, ev, marker) {
    return http.json(single(id), {
      token: await getToken(),
      method: 'PATCH',
      body: {
        subject: ev.title,
        body: { contentType: 'text', content: `${NOTE}\n\n${marker}` },
        ...times(ev),
        // See the note in google.js: a copy someone flipped to "free" by hand
        // stops blocking the slot, and only a patch can put it back.
        showAs: 'busy',
      },
    });
  }

  async function remove(id) {
    return http.json(single(id), {
      token: await getToken(),
      method: 'DELETE',
      tolerate: [404, 410],
    });
  }

  return { name: 'Microsoft 365', side: 'ms', list, create, patch, remove };
}
