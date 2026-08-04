import test from 'node:test';
import assert from 'node:assert/strict';

import { createGoogleCalendar } from '../src/google.js';
import { createGraphCalendar } from '../src/graph.js';
import { makeMarker } from '../src/marker.js';

/** http.json zwracajacy kolejne przygotowane strony i zapisujacy zapytania. */
function fakeHttp(pages = []) {
  const calls = [];
  const queue = [...pages];
  return {
    calls,
    json: async (url, opts = {}) => {
      calls.push({ url: new URL(String(url)), opts });
      return queue.shift() ?? null;
    },
  };
}

const getToken = async () => 'tok';
const WINDOW = [new Date('2026-08-01T00:00:00Z'), new Date('2026-08-31T00:00:00Z')];

// ------------------------------------------------------------------- Google

test('Google: normalizacja zdarzen', async () => {
  const marker = makeMarker('m0123456789abcdef', 'aabbccddee');
  const http = fakeHttp([
    {
      items: [
        {
          id: 'e1',
          iCalUID: 'e1@google.com',
          summary: 'Standup',
          start: { dateTime: '2026-08-03T11:00:00+02:00' },
          end: { dateTime: '2026-08-03T11:15:00+02:00' },
        },
        {
          id: 'e2',
          summary: 'Wolne',
          transparency: 'transparent',
          start: { dateTime: '2026-08-03T14:00:00Z' },
          end: { dateTime: '2026-08-03T15:00:00Z' },
        },
        {
          id: 'e3',
          summary: 'Urlop',
          start: { date: '2026-08-10' },
          end: { date: '2026-08-15' },
        },
        {
          id: 'e4',
          summary: 'Odrzucone',
          attendees: [{ self: true, responseStatus: 'declined' }],
          start: { dateTime: '2026-08-04T09:00:00Z' },
          end: { dateTime: '2026-08-04T10:00:00Z' },
        },
        {
          id: 'e5',
          summary: 'Kopia',
          description: `nota\n\n${marker}`,
          start: { dateTime: '2026-08-05T09:00:00Z' },
          end: { dateTime: '2026-08-05T10:00:00Z' },
        },
      ],
    },
  ]);

  const events = await createGoogleCalendar({ http, getToken }).list(...WINDOW);

  assert.equal(events.length, 5);
  assert.deepEqual(
    { start: events[0].start, end: events[0].end, uid: events[0].uid, busy: events[0].busy },
    {
      start: '2026-08-03T09:00:00.000Z',
      end: '2026-08-03T09:15:00.000Z',
      uid: 'e1@google.com',
      busy: true,
    },
    'czasy z offsetem sa sprowadzane do UTC',
  );
  assert.equal(events[1].busy, false, 'transparency=transparent to termin wolny');
  assert.deepEqual(
    { allDay: events[2].allDay, start: events[2].start, end: events[2].end },
    { allDay: true, start: '2026-08-10', end: '2026-08-15' },
  );
  assert.equal(events[3].declined, true);
  assert.deepEqual(events[4].marker, { key: 'm0123456789abcdef', hash: 'aabbccddee' });
});

test('Google: adnotacje kalendarza i odwolane zdarzenia nie sa zdarzeniami', async () => {
  const base = {
    start: { dateTime: '2026-08-03T09:00:00Z' },
    end: { dateTime: '2026-08-03T10:00:00Z' },
  };
  const http = fakeHttp([
    {
      items: [
        { id: 'a', eventType: 'workingLocation', summary: 'Biuro', ...base },
        { id: 'b', eventType: 'birthday', summary: 'Urodziny', start: { date: '2026-08-03' }, end: { date: '2026-08-04' } },
        { id: 'c', status: 'cancelled', summary: 'Odwolane', ...base },
        { id: 'd', eventType: 'outOfOffice', summary: 'Poza biurem', ...base },
        { id: 'e', eventType: 'focusTime', summary: 'Skupienie', ...base },
        { id: 'f', summary: 'Zwykle', ...base },
      ],
    },
  ]);

  const ids = (await createGoogleCalendar({ http, getToken }).list(...WINDOW)).map((e) => e.id);
  assert.deepEqual(ids, ['d', 'e', 'f']);
});

test('Google: paginacja przechodzi przez wszystkie strony', async () => {
  const ev = (id) => ({
    id,
    start: { dateTime: '2026-08-03T09:00:00Z' },
    end: { dateTime: '2026-08-03T10:00:00Z' },
  });
  const http = fakeHttp([
    { items: [ev('a')], nextPageToken: 'p2' },
    { items: [ev('b')] },
  ]);

  const events = await createGoogleCalendar({ http, getToken }).list(...WINDOW);

  assert.deepEqual(events.map((e) => e.id), ['a', 'b']);
  assert.equal(http.calls[0].url.searchParams.get('singleEvents'), 'true', 'serie musza przyjsc rozwiniete');
  assert.equal(http.calls[1].url.searchParams.get('pageToken'), 'p2');
});

test('Google: kalendarz inny niz primary trafia do sciezki zakodowany', async () => {
  const http = fakeHttp([{ items: [] }]);
  await createGoogleCalendar({ http, getToken, calendarId: 'praca@example.com' }).list(...WINDOW);
  assert.match(http.calls[0].url.pathname, /calendars\/praca%40example\.com\/events$/);
});

test('Google: tworzone kopie sa prywatne, bez przypomnien i ze znacznikiem', async () => {
  const http = fakeHttp([{}]);
  const marker = makeMarker('m0123456789abcdef', 'aabbccddee');
  await createGoogleCalendar({ http, getToken }).create(
    { title: 'Zajete', start: '2026-08-03T09:00:00.000Z', end: '2026-08-03T10:00:00.000Z', allDay: false },
    marker,
  );

  const { body } = http.calls[0].opts;
  assert.equal(body.summary, 'Zajete');
  assert.ok(body.description.includes(marker));
  assert.deepEqual(body.start, { dateTime: '2026-08-03T09:00:00.000Z', timeZone: 'UTC' });
  assert.equal(body.transparency, 'opaque', 'kopia ma blokowac termin');
  assert.equal(body.visibility, 'private');
  assert.deepEqual(body.reminders, { useDefault: false, overrides: [] }, 'kopia nie moze dzwonic');
});

test('Google: zdarzenie calodniowe uzywa pol date, nie dateTime', async () => {
  const http = fakeHttp([{}]);
  await createGoogleCalendar({ http, getToken }).create(
    { title: 'Zajete', start: '2026-08-10', end: '2026-08-15', allDay: true },
    makeMarker('m0123456789abcdef', 'aabbccddee'),
  );
  assert.deepEqual(http.calls[0].opts.body.start, { date: '2026-08-10' });
  assert.deepEqual(http.calls[0].opts.body.end, { date: '2026-08-15' });
});

test('Google: kasowanie toleruje zdarzenie, ktorego juz nie ma', async () => {
  const http = fakeHttp([null]);
  await createGoogleCalendar({ http, getToken }).remove('e1');
  assert.equal(http.calls[0].opts.method, 'DELETE');
  assert.deepEqual(http.calls[0].opts.tolerate, [404, 410]);
});

// -------------------------------------------------------------------- Graph

test('Graph: normalizacja zdarzen', async () => {
  const marker = makeMarker('g0123456789abcdef', 'aabbccddee');
  const http = fakeHttp([
    {
      value: [
        {
          id: 'm1',
          iCalUId: 'uid-1',
          subject: 'Przeglad',
          start: { dateTime: '2026-08-03T09:00:00.0000000' },
          end: { dateTime: '2026-08-03T10:00:00.0000000' },
        },
        {
          id: 'm2',
          subject: 'Wolne',
          showAs: 'free',
          start: { dateTime: '2026-08-03T12:00:00.0000000' },
          end: { dateTime: '2026-08-03T13:00:00.0000000' },
        },
        {
          id: 'm3',
          subject: 'Odrzucone',
          responseStatus: { response: 'declined' },
          start: { dateTime: '2026-08-04T09:00:00.0000000' },
          end: { dateTime: '2026-08-04T10:00:00.0000000' },
        },
        {
          id: 'm4',
          subject: 'Kopia',
          body: { contentType: 'html', content: `<html><body><p>${marker}</p></body></html>` },
          start: { dateTime: '2026-08-05T09:00:00.0000000' },
          end: { dateTime: '2026-08-05T10:00:00.0000000' },
        },
        {
          id: 'm5',
          subject: 'Odwolane',
          isCancelled: true,
          start: { dateTime: '2026-08-06T09:00:00.0000000' },
          end: { dateTime: '2026-08-06T10:00:00.0000000' },
        },
      ],
    },
  ]);

  const events = await createGraphCalendar({ http, getToken }).list(...WINDOW);

  assert.deepEqual(events.map((e) => e.id), ['m1', 'm2', 'm3', 'm4'], 'odwolane odpadaja');
  assert.equal(events[0].start, '2026-08-03T09:00:00.000Z', 'czas bez sufiksu Z to UTC z naglowka Prefer');
  assert.equal(events[0].uid, 'uid-1');
  assert.equal(events[1].busy, false);
  assert.equal(events[2].declined, true);
  assert.deepEqual(events[3].marker, { key: 'g0123456789abcdef', hash: 'aabbccddee' });
  assert.equal(http.calls[0].opts.headers.Prefer, 'outlook.timezone="UTC"');
});

test('Graph: calodniowe w strefie innej niz UTC daje poprawna date', async () => {
  // Warszawa latem: polnoc lokalna to 22:00 dnia poprzedniego w UTC.
  const http = fakeHttp([
    {
      value: [
        {
          id: 'm1',
          subject: 'Urlop',
          isAllDay: true,
          start: { dateTime: '2026-08-09T22:00:00.0000000' },
          end: { dateTime: '2026-08-14T22:00:00.0000000' },
        },
      ],
    },
  ]);

  const [ev] = await createGraphCalendar({ http, getToken }).list(...WINDOW);
  assert.deepEqual(
    { allDay: ev.allDay, start: ev.start, end: ev.end },
    { allDay: true, start: '2026-08-10', end: '2026-08-15' },
  );
});

test('Graph: paginacja idzie za @odata.nextLink', async () => {
  const ev = (id) => ({
    id,
    start: { dateTime: '2026-08-03T09:00:00.0000000' },
    end: { dateTime: '2026-08-03T10:00:00.0000000' },
  });
  const http = fakeHttp([
    { value: [ev('a')], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendarView?$skip=250' },
    { value: [ev('b')] },
  ]);

  const events = await createGraphCalendar({ http, getToken }).list(...WINDOW);

  assert.deepEqual(events.map((e) => e.id), ['a', 'b']);
  assert.equal(http.calls[1].url.searchParams.get('$skip'), '250');
});

test('Graph: tworzona kopia jest zajetoscia bez przypomnien', async () => {
  const http = fakeHttp([{}]);
  const marker = makeMarker('g0123456789abcdef', 'aabbccddee');
  await createGraphCalendar({ http, getToken }).create(
    { title: 'Zajete', start: '2026-08-03T09:00:00.000Z', end: '2026-08-03T10:00:00.000Z', allDay: false },
    marker,
  );

  const { body } = http.calls[0].opts;
  assert.equal(body.subject, 'Zajete');
  assert.ok(body.body.content.includes(marker));
  assert.deepEqual(body.start, { dateTime: '2026-08-03T09:00:00.000', timeZone: 'UTC' });
  assert.equal(body.showAs, 'busy');
  assert.equal(body.isReminderOn, false);
  assert.equal(body.sensitivity, 'private');
});

test('Graph: kopia calodniowa to isAllDay z polnoca UTC', async () => {
  const http = fakeHttp([{}]);
  await createGraphCalendar({ http, getToken }).create(
    { title: 'Zajete', start: '2026-08-10', end: '2026-08-15', allDay: true },
    makeMarker('g0123456789abcdef', 'aabbccddee'),
  );

  const { body } = http.calls[0].opts;
  assert.equal(body.isAllDay, true);
  assert.deepEqual(body.start, { dateTime: '2026-08-10T00:00:00', timeZone: 'UTC' });
  assert.deepEqual(body.end, { dateTime: '2026-08-15T00:00:00', timeZone: 'UTC' });
});
