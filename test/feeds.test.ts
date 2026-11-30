import { describe, expect, it } from 'vitest';
import { downloadFeed, fetchFeedEvents, MAX_FEED_BYTES, parseFeeds, skipEvents } from '../server/src/calendar/feeds.js';
import { mergeEvents } from '../server/src/calendar/household.js';
import { loadConfig } from '../server/src/config.js';
import type { CalendarEvent } from '../shared/types.js';

describe('parseFeeds', () => {
  it('reads CALENDAR_FEED_* variables, naming each from its variable', () => {
    const feeds = parseFeeds({
      CALENDAR_FEED_SWIM_CLASS: 'webcal://club.example.com/swim.ics',
      CALENDAR_FEED_DAYCARE: 'family|https://calendar.google.com/calendar/ical/abc/basic.ics',
      CALENDAR_FEED_MY_WORKOUTS: ' You | https://x.example/a.ics ',
      CALENDAR_FEED_EMPTY: '',
      OTHER: 'ignored',
    });
    expect(feeds).toEqual([
      { name: 'Daycare', key: 'daycare', person: 'family', url: 'https://calendar.google.com/calendar/ical/abc/basic.ics' },
      { name: 'My workouts', key: 'my_workouts', person: 'you', url: 'https://x.example/a.ics' },
      { name: 'Swim class', key: 'swim_class', person: 'family', url: 'https://club.example.com/swim.ics' },
    ]);
  });

  it('marks a "meals|" link as a meal plan', () => {
    const [feed] = parseFeeds({ CALENDAR_FEED_MEALS: 'meals|https://x.example/meals.ics' });
    expect(feed).toMatchObject({ person: 'family', kind: 'meal' });
  });

  it("accepts kids| for the children's calendars", () => {
    const [feed] = parseFeeds({ CALENDAR_FEED_DAYCARE: 'kids|https://x.example/d.ics' });
    expect(feed).toMatchObject({ person: 'kids' });
  });

  it('attaches a CALENDAR_SKIP_* list to the link of the same name', () => {
    const [feed] = parseFeeds({
      CALENDAR_FEED_DAYCARE: 'kids|https://x.example/d.ics',
      CALENDAR_SKIP_DAYCARE: ' Birthday,  Open   House ,, weekly ',
    });
    expect(feed!.skip).toEqual(['birthday', 'open house', 'weekly']);
  });

  it('attaches a CALENDAR_KEEP_* list too', () => {
    const [feed] = parseFeeds({ CALENDAR_FEED_DAYCARE: 'kids|https://x.example/d.ics', CALENDAR_KEEP_DAYCARE: 'Closed' });
    expect(feed!.keep).toEqual(['closed']);
  });

  it('rejects a skip or keep list with no matching link', () => {
    expect(() => parseFeeds({ CALENDAR_SKIP_DAYCARE: 'birthday', CALENDAR_KEEP_SCHOOL: 'closed' })).toThrow(
      /CALENDAR_SKIP_DAYCARE: no calendar link named CALENDAR_FEED_DAYCARE[\s\S]*CALENDAR_KEEP_SCHOOL/,
    );
  });

  it('lists every problem at once', () => {
    expect(() =>
      parseFeeds({
        CALENDAR_FEED_A: 'grandma|https://x.example/a.ics',
        CALENDAR_FEED_B: 'family|not a link',
        CALENDAR_FEED_C: 'ftp://x.example/c.ics',
        'CALENDAR_FEED_bad-name': 'https://x.example',
      }),
    ).toThrow(/CALENDAR_FEED_A[\s\S]*CALENDAR_FEED_B[\s\S]*CALENDAR_FEED_C[\s\S]*bad-name/);
  });

  it('is part of the main config', () => {
    const c = loadConfig({ LATITUDE: '1', LONGITUDE: '1', CALENDAR_FEED_DAYCARE: 'https://x.example/d.ics' });
    expect(c.calendar.feeds.map((f) => f.name)).toEqual(['Daycare']);
  });
});

const ICS = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:swim-1\r\nSUMMARY:Swim lesson\r\nDTSTART:20261125T220000Z\r\nDTEND:20261125T224500Z\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT\r\nEND:VCALENDAR`;
const respond = (body: string, status = 200, headers: Record<string, string> = {}) =>
  (async () => new Response(body, { status, headers })) as unknown as typeof fetch;

describe('downloadFeed', () => {
  it('accepts iCalendar data', async () => {
    expect(await downloadFeed('https://x', respond(ICS))).toContain('BEGIN:VCALENDAR');
  });

  it('explains the common mistakes', async () => {
    await expect(downloadFeed('https://x', respond('<html>Google Calendar</html>'))).rejects.toThrow(/web page/);
    await expect(downloadFeed('https://x', respond('', 404))).rejects.toThrow(/no longer exists/);
    await expect(downloadFeed('https://x', respond('', 403))).rejects.toThrow(/Secret address/);
    await expect(downloadFeed('https://x', respond('', 500))).rejects.toThrow(/500/);
    await expect(downloadFeed('https://x', respond('', 200, { 'content-length': String(MAX_FEED_BYTES + 1) }))).rejects.toThrow(
      /too large/,
    );
  });
});

describe('fetchFeedEvents', () => {
  it('expands the feed into this week, coloured for its person', async () => {
    const events = await fetchFeedEvents(
      { name: 'Swim', key: 'swim', person: 'family', url: 'https://x' },
      new Date('2026-11-24T15:00:00Z'),
      'America/New_York',
      respond(ICS),
    );
    // The window runs from the November grid through May 2027's (the month screen pages 6 months ahead).
    expect(events.slice(0, 2).map((e) => [e.title, e.start, e.person])).toEqual([
      ['Swim lesson', '2026-11-25T22:00:00.000Z', 'family'],
      ['Swim lesson', '2026-12-02T22:00:00.000Z', 'family'],
    ]);
    expect(events.at(-1)!.start).toBe('2027-06-02T22:00:00.000Z'); // last Wednesday in May's grid (DST: 6 pm EDT)
  });
});

describe('skipEvents', () => {
  const ev = (title: string): CalendarEvent => ({ id: title, title, person: 'kids', allDay: true, start: '2026-12-01', end: '2026-12-02' });
  const titles = (skip: string[], list: string[]) => skipEvents(list.map(ev), skip).map((e) => e.title);

  it('drops titles containing a skip word, in any case', () => {
    expect(titles(['birthday', 'weekly'], ['Happy Birthday Noah!', 'Weekly Music Classes', 'School Closed - Winter Break'])).toEqual([
      'School Closed - Winter Break',
    ]);
  });

  it('matches whole words only, so "class" keeps "Classes Resume"', () => {
    expect(titles(['class'], ['Piano/Ukelele Class', 'Soccer Stars Makeup Class', 'Classes Resume', 'Classical concert'])).toEqual([
      'Classes Resume',
      'Classical concert',
    ]);
  });

  it('matches phrases across any spacing, and treats symbols literally', () => {
    expect(titles(['open house', 'c++'], ['Open  House #2!', 'Open day', 'C++ club', 'Household tips'])).toEqual([
      'Open day',
      'Household tips',
    ]);
  });

  it('keeps titles with a keep word even when they match a skip word', () => {
    const list = ['School Closed/Happy Birthday America', 'Happy Birthday Noah!'].map(ev);
    expect(skipEvents(list, ['birthday'], ['closed']).map((e) => e.title)).toEqual(['School Closed/Happy Birthday America']);
  });

  it('keeps everything without a skip list', () => {
    expect(titles([], ['A', 'B'])).toEqual(['A', 'B']);
  });

  it('applies to fetched events', async () => {
    const events = await fetchFeedEvents(
      { name: 'Swim', key: 'swim', person: 'kids', url: 'https://x', skip: ['lesson'] },
      new Date('2026-11-24T15:00:00Z'),
      'America/New_York',
      respond(ICS),
    );
    expect(events).toEqual([]);
  });
});

describe('mergeEvents', () => {
  const ev = (id: string, person: CalendarEvent['person'], start: string): CalendarEvent => ({
    id,
    title: id,
    person,
    allDay: false,
    start,
    end: start,
  });

  it('keeps one copy of each occurrence, sorted by start', () => {
    const merged = mergeEvents([
      [ev('b', 'you', '2026-11-24T18:00:00Z'), ev('x', 'you', '2026-11-24T10:00:00Z')],
      [ev('x', 'you', '2026-11-24T10:00:00Z'), ev('a', 'family', '2026-11-24')],
    ]);
    expect(merged.map((e) => e.id)).toEqual(['a', 'x', 'b']);
  });

  it('colours an occurrence from two different people as family', () => {
    const merged = mergeEvents([[ev('x', 'you', '2026-11-24T10:00:00Z')], [ev('x', 'partner', '2026-11-24T10:00:00Z')]]);
    expect(merged).toEqual([{ ...ev('x', 'family', '2026-11-24T10:00:00Z') }]);
  });
});

describe('marathi-festivals preset', () => {
  const india = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${[
    ['d1', '20271029', 'Diwali/Deepavali'],
    ['d2', '20271031', 'Bhai Duj'],
    ['j1', '20271027', 'Janmashtami'],
    ['j2', '20271027', 'Janmashtami (Smarta)'],
    ['o1', '20271028', 'Onam'],
  ]
    .map(
      ([uid, day, title]) =>
        `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${title}\r\nDTSTART;VALUE=DATE:${day}\r\nDTEND;VALUE=DATE:${day}\r\nEND:VEVENT`,
    )
    .join('\r\n')}\r\nEND:VCALENDAR`; // zero-length all-day events count as their start day

  it('is enabled with preset:marathi-festivals and defaults to family', () => {
    const [feed] = parseFeeds({ CALENDAR_FEED_MARATHI_FESTIVALS: 'preset:marathi-festivals' });
    expect(feed).toMatchObject({ name: 'Marathi festivals', person: 'family' });
    expect(feed?.url).toContain('en.indian%23holiday');
    expect(() => parseFeeds({ CALENDAR_FEED_X: 'preset:nope' })).toThrow(/available: marathi-festivals/);
  });

  it('keeps only Marathi festivals, renamed, without duplicates', async () => {
    const [feed] = parseFeeds({ CALENDAR_FEED_MARATHI_FESTIVALS: 'preset:marathi-festivals' });
    const events = await fetchFeedEvents(feed!, new Date('2027-10-26T15:00:00Z'), 'America/New_York', respond(india));
    expect(events.map((e) => [e.start, e.title]).sort()).toEqual([
      ['2027-10-27', 'Gokulashtami'],
      ['2027-10-29', 'Lakshmi Pujan'],
      ['2027-10-31', 'Bhaubeej'],
      ['2028-05-01', 'Maharashtra Din'], // the window reaches April 2028's grid (through early May)
    ]);
  });

  it('adds Maharashtra Din on 1 May when it falls in the window', async () => {
    const [feed] = parseFeeds({ CALENDAR_FEED_MARATHI_FESTIVALS: 'preset:marathi-festivals' });
    const events = await fetchFeedEvents(
      feed!,
      new Date('2027-04-29T15:00:00Z'),
      'America/New_York',
      respond('BEGIN:VCALENDAR\r\nEND:VCALENDAR'),
    );
    expect(events).toEqual([
      {
        id: 'marathi_festivals|Maharashtra Din|2027-05-01',
        title: 'Maharashtra Din',
        person: 'family',
        allDay: true,
        start: '2027-05-01',
        end: '2027-05-02',
      },
    ]);
    const none = await fetchFeedEvents(
      feed!,
      new Date('2027-06-01T15:00:00Z'),
      'America/New_York',
      respond('BEGIN:VCALENDAR\r\nEND:VCALENDAR'),
    );
    expect(none).toEqual([]);
  });
});
