/**
 * Adapter Google Calendar API v3.
 *
 * `singleEvents=true` rozwija serie cykliczne w gotowe instancje, dzieki czemu
 * rdzen nie musi rozumiec RRULE.
 */

import { readMarker } from './marker.js';

const BASE = 'https://www.googleapis.com/calendar/v3/calendars';

/**
 * Typy zdarzen, ktore realnie blokuja termin. `workingLocation` i `birthday` to
 * adnotacje na kalendarzu - skopiowane wygladalyby jak calodzienne zajetosci.
 */
const BLOCKING_TYPES = new Set(['default', 'focusTime', 'outOfOffice']);

const NOTE = 'Kopia z Microsoft 365 (calsync) - nie edytuj, zmiany zostana nadpisane.';

function normalize(e) {
  const allDay = Boolean(e.start?.date);
  const self = (e.attendees ?? []).find((a) => a.self);
  return {
    side: 'google',
    id: e.id,
    uid: e.iCalUID || e.id,
    title: e.summary || '(bez tytulu)',
    start: allDay ? e.start.date : new Date(e.start.dateTime).toISOString(),
    end: allDay ? e.end.date : new Date(e.end.dateTime).toISOString(),
    allDay,
    busy: e.transparency !== 'transparent',
    declined: self?.responseStatus === 'declined',
    marker: readMarker(e.description),
  };
}

function times(ev) {
  return ev.allDay
    ? { start: { date: ev.start }, end: { date: ev.end } }
    : {
        start: { dateTime: ev.start, timeZone: 'UTC' },
        end: { dateTime: ev.end, timeZone: 'UTC' },
      };
}

export function createGoogleCalendar({ http, getToken, calendarId = 'primary' }) {
  const collection = `${BASE}/${encodeURIComponent(calendarId)}/events`;
  const single = (id) => `${collection}/${encodeURIComponent(id)}`;

  async function list(from, to) {
    const items = [];
    let pageToken;

    do {
      const url = new URL(collection);
      url.searchParams.set('timeMin', from.toISOString());
      url.searchParams.set('timeMax', to.toISOString());
      url.searchParams.set('singleEvents', 'true');
      url.searchParams.set('showDeleted', 'false');
      url.searchParams.set('maxResults', '2500');
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const page = await http.json(url, { token: await getToken() });
      items.push(...(page?.items ?? []));
      pageToken = page?.nextPageToken;
    } while (pageToken);

    return items
      .filter((e) => e.status !== 'cancelled' && e.start && e.end)
      .filter((e) => BLOCKING_TYPES.has(e.eventType ?? 'default'))
      .map(normalize);
  }

  async function create(ev, marker) {
    return http.json(collection, {
      token: await getToken(),
      method: 'POST',
      body: {
        summary: ev.title,
        description: `${NOTE}\n\n${marker}`,
        ...times(ev),
        transparency: 'opaque',
        visibility: 'private',
        reminders: { useDefault: false, overrides: [] },
      },
    });
  }

  async function patch(id, ev, marker) {
    return http.json(single(id), {
      token: await getToken(),
      method: 'PATCH',
      body: {
        summary: ev.title,
        description: `${NOTE}\n\n${marker}`,
        ...times(ev),
      },
    });
  }

  async function remove(id) {
    // Google zwraca 410 dla zdarzenia juz skasowanego - to sukces, nie blad.
    return http.json(single(id), {
      token: await getToken(),
      method: 'DELETE',
      tolerate: [404, 410],
    });
  }

  return { name: 'Google', side: 'google', list, create, patch, remove };
}
