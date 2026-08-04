import test from 'node:test';
import assert from 'node:assert/strict';

import { createGoogleCalendar } from '../src/google.js';
import { createGraphCalendar } from '../src/graph.js';
import { makeMarker } from '../src/marker.js';

/** http.json serving prepared pages in order and recording every request. */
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

test('Google: event normalization', async () => {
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
          summary: 'Day off',
          transparency: 'transparent',
          start: { dateTime: '2026-08-03T14:00:00Z' },
          end: { dateTime: '2026-08-03T15:00:00Z' },
        },
        {
          id: 'e3',
          summary: 'Vacation',
          start: { date: '2026-08-10' },
          end: { date: '2026-08-15' },
        },
        {
          id: 'e4',
          summary: 'Declined',
          attendees: [{ self: true, responseStatus: 'declined' }],
          start: { dateTime: '2026-08-04T09:00:00Z' },
          end: { dateTime: '2026-08-04T10:00:00Z' },
        },
        {
          id: 'e5',
          summary: 'Copy',
          description: `note\n\n${marker}`,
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
    'times carrying an offset are normalized to UTC',
  );
  assert.equal(events[1].busy, false, 'transparency=transparent means a free slot');
  assert.deepEqual(
    { allDay: events[2].allDay, start: events[2].start, end: events[2].end },
    { allDay: true, start: '2026-08-10', end: '2026-08-15' },
  );
  assert.equal(events[3].declined, true);
  assert.deepEqual(events[4].marker, { key: 'm0123456789abcdef', hash: 'aabbccddee' });
});

test('Google: calendar annotations and cancelled events are not events', async () => {
  const base = {
    start: { dateTime: '2026-08-03T09:00:00Z' },
    end: { dateTime: '2026-08-03T10:00:00Z' },
  };
  const http = fakeHttp([
    {
      items: [
        { id: 'a', eventType: 'workingLocation', summary: 'Office', ...base },
        { id: 'b', eventType: 'birthday', summary: 'Birthday', start: { date: '2026-08-03' }, end: { date: '2026-08-04' } },
        { id: 'c', status: 'cancelled', summary: 'Cancelled', ...base },
        { id: 'd', eventType: 'outOfOffice', summary: 'Out of office', ...base },
        { id: 'e', eventType: 'focusTime', summary: 'Focus time', ...base },
        { id: 'f', summary: 'Ordinary meeting', ...base },
      ],
    },
  ]);

  const ids = (await createGoogleCalendar({ http, getToken }).list(...WINDOW)).map((e) => e.id);
  assert.deepEqual(ids, ['d', 'e', 'f']);
});

test('Google: pagination walks every page', async () => {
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
  assert.equal(http.calls[0].url.searchParams.get('singleEvents'), 'true', 'a recurring series must arrive already expanded');
  assert.equal(http.calls[1].url.searchParams.get('pageToken'), 'p2');
});

test('Google: a non-primary calendar is URL-encoded into the path', async () => {
  const http = fakeHttp([{ items: [] }]);
  await createGoogleCalendar({ http, getToken, calendarId: 'work@example.com' }).list(...WINDOW);
  assert.match(http.calls[0].url.pathname, /calendars\/work%40example\.com\/events$/);
});

test('Google: created copies are private, reminder-free and carry the marker', async () => {
  const http = fakeHttp([{}]);
  const marker = makeMarker('m0123456789abcdef', 'aabbccddee');
  await createGoogleCalendar({ http, getToken }).create(
    { title: 'Busy', start: '2026-08-03T09:00:00.000Z', end: '2026-08-03T10:00:00.000Z', allDay: false },
    marker,
  );

  const { body } = http.calls[0].opts;
  assert.equal(body.summary, 'Busy');
  assert.ok(body.description.includes(marker));
  assert.deepEqual(body.start, { dateTime: '2026-08-03T09:00:00.000Z', timeZone: 'UTC' });
  assert.equal(body.transparency, 'opaque', 'the copy must block the slot');
  assert.equal(body.visibility, 'private');
  assert.deepEqual(body.reminders, { useDefault: false, overrides: [] }, 'the copy must not ring');
});

test('Google: an all-day event uses date fields, not dateTime', async () => {
  const http = fakeHttp([{}]);
  await createGoogleCalendar({ http, getToken }).create(
    { title: 'Busy', start: '2026-08-10', end: '2026-08-15', allDay: true },
    makeMarker('m0123456789abcdef', 'aabbccddee'),
  );
  assert.deepEqual(http.calls[0].opts.body.start, { date: '2026-08-10' });
  assert.deepEqual(http.calls[0].opts.body.end, { date: '2026-08-15' });
});

test('Google: patching puts the busy status back', async () => {
  const http = fakeHttp([{}]);
  const marker = makeMarker('m0123456789abcdef', 'aabbccddee');
  await createGoogleCalendar({ http, getToken }).patch(
    'e1',
    { title: 'Busy', start: '2026-08-03T09:00:00.000Z', end: '2026-08-03T11:00:00.000Z', allDay: false },
    marker,
  );

  const { body, method } = http.calls[0].opts;
  assert.equal(method, 'PATCH');
  assert.equal(body.transparency, 'opaque', 'a copy someone set to free must start blocking again');
  assert.ok(body.description.includes(marker));
});

test('Google: deleting tolerates an event that is already gone', async () => {
  const http = fakeHttp([null]);
  await createGoogleCalendar({ http, getToken }).remove('e1');
  assert.equal(http.calls[0].opts.method, 'DELETE');
  assert.deepEqual(http.calls[0].opts.tolerate, [404, 410]);
});

// -------------------------------------------------------------------- Graph

test('Graph: event normalization', async () => {
  const marker = makeMarker('g0123456789abcdef', 'aabbccddee');
  const http = fakeHttp([
    {
      value: [
        {
          id: 'm1',
          iCalUId: 'uid-1',
          subject: 'Review',
          start: { dateTime: '2026-08-03T09:00:00.0000000' },
          end: { dateTime: '2026-08-03T10:00:00.0000000' },
        },
        {
          id: 'm2',
          subject: 'Day off',
          showAs: 'free',
          start: { dateTime: '2026-08-03T12:00:00.0000000' },
          end: { dateTime: '2026-08-03T13:00:00.0000000' },
        },
        {
          id: 'm3',
          subject: 'Declined',
          responseStatus: { response: 'declined' },
          start: { dateTime: '2026-08-04T09:00:00.0000000' },
          end: { dateTime: '2026-08-04T10:00:00.0000000' },
        },
        {
          id: 'm4',
          subject: 'Copy',
          body: { contentType: 'html', content: `<html><body><p>${marker}</p></body></html>` },
          start: { dateTime: '2026-08-05T09:00:00.0000000' },
          end: { dateTime: '2026-08-05T10:00:00.0000000' },
        },
        {
          id: 'm5',
          subject: 'Cancelled',
          isCancelled: true,
          start: { dateTime: '2026-08-06T09:00:00.0000000' },
          end: { dateTime: '2026-08-06T10:00:00.0000000' },
        },
      ],
    },
  ]);

  const events = await createGraphCalendar({ http, getToken }).list(...WINDOW);

  assert.deepEqual(events.map((e) => e.id), ['m1', 'm2', 'm3', 'm4'], 'cancelled events are dropped');
  assert.equal(events[0].start, '2026-08-03T09:00:00.000Z', 'a time with no Z suffix is UTC from the Prefer header');
  assert.equal(events[0].uid, 'uid-1');
  assert.equal(events[1].busy, false);
  assert.equal(events[2].declined, true);
  assert.deepEqual(events[3].marker, { key: 'g0123456789abcdef', hash: 'aabbccddee' });
  assert.equal(http.calls[0].opts.headers.Prefer, 'outlook.timezone="UTC"');
});

test('Graph: an all-day event in a non-UTC zone yields the correct date', async () => {
  // Warsaw in summer: local midnight is 22:00 the previous day in UTC.
  const http = fakeHttp([
    {
      value: [
        {
          id: 'm1',
          subject: 'Vacation',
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

test('Graph: pagination follows @odata.nextLink', async () => {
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

test('Graph: a created copy is busy with no reminders', async () => {
  const http = fakeHttp([{}]);
  const marker = makeMarker('g0123456789abcdef', 'aabbccddee');
  await createGraphCalendar({ http, getToken }).create(
    { title: 'Busy', start: '2026-08-03T09:00:00.000Z', end: '2026-08-03T10:00:00.000Z', allDay: false },
    marker,
  );

  const { body } = http.calls[0].opts;
  assert.equal(body.subject, 'Busy');
  assert.ok(body.body.content.includes(marker));
  assert.deepEqual(body.start, { dateTime: '2026-08-03T09:00:00.000', timeZone: 'UTC' });
  assert.equal(body.showAs, 'busy');
  assert.equal(body.isReminderOn, false);
  assert.equal(body.sensitivity, 'private');
});

test('Graph: patching puts the busy status back', async () => {
  const http = fakeHttp([{}]);
  const marker = makeMarker('g0123456789abcdef', 'aabbccddee');
  await createGraphCalendar({ http, getToken }).patch(
    'e1',
    { title: 'Busy', start: '2026-08-03T09:00:00.000Z', end: '2026-08-03T11:00:00.000Z', allDay: false },
    marker,
  );

  const { body, method } = http.calls[0].opts;
  assert.equal(method, 'PATCH');
  assert.equal(body.showAs, 'busy', 'a copy someone set to free must start blocking again');
  assert.ok(body.body.content.includes(marker));
});

test('Graph: an all-day copy is isAllDay at UTC midnight', async () => {
  const http = fakeHttp([{}]);
  await createGraphCalendar({ http, getToken }).create(
    { title: 'Busy', start: '2026-08-10', end: '2026-08-15', allDay: true },
    makeMarker('g0123456789abcdef', 'aabbccddee'),
  );

  const { body } = http.calls[0].opts;
  assert.equal(body.isAllDay, true);
  assert.deepEqual(body.start, { dateTime: '2026-08-10T00:00:00', timeZone: 'UTC' });
  assert.deepEqual(body.end, { dateTime: '2026-08-15T00:00:00', timeZone: 'UTC' });
});
