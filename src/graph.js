/**
 * Adapter Microsoft Graph (kalendarz domyslny skrzynki).
 *
 * `calendarView` zwraca rozwiniete instancje serii cyklicznej, wiec - tak jak
 * po stronie Google - rdzen nie dotyka regul powtarzania.
 */

import { readMarker } from './marker.js';

const BASE = 'https://graph.microsoft.com/v1.0/me';
const SELECT = 'id,iCalUId,subject,start,end,isAllDay,showAs,isCancelled,body,responseStatus';
const DAY_MS = 86_400_000;

const NOTE = 'Kopia z Google Calendar (calsync) - nie edytuj, zmiany zostana nadpisane.';

/** Graph z naglowkiem Prefer zwraca czas bez oznaczenia strefy - to zawsze UTC. */
const asUtc = (raw) => (raw.endsWith('Z') ? raw : `${raw}Z`);

/**
 * Data zdarzenia calodniowego. Graph przechowuje je jako polnoc w strefie
 * skrzynki, a naglowek Prefer przelicza to na UTC - dla Warszawy wychodzi 22:00
 * dnia poprzedniego. Zaokraglenie do najblizszej polnocy UTC odtwarza wlasciwa
 * date dla stref z zakresu -12..+12.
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
    title: e.subject || '(bez tytulu)',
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
        // Bez tego Graph zwraca czasy w strefie skrzynki, a ta potrafi sie zmienic.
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
