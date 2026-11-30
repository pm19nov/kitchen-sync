import { describe, expect, it } from 'vitest';
import { expandCalendarData } from '../server/src/calendar/ics.js';

const NY = 'America/New_York';
const VTZ = `BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:DAYLIGHT
TZOFFSETFROM:-0500
TZOFFSETTO:-0400
DTSTART:20070311T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
DTSTART:20071104T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE`;
const cal = (...events: string[]) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${VTZ}\r\n${events.join('\r\n')}\r\nEND:VCALENDAR`;
const vevent = (lines: string) =>
  `BEGIN:VEVENT\r\n${lines
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .join('\r\n')}\r\nEND:VEVENT`;

const range = (start: string, end: string) => ({
  person: 'you' as const,
  rangeStart: new Date(start),
  rangeEnd: new Date(end),
  timezone: NY,
});
const NOV = range('2026-11-01T04:00:00Z', '2026-12-01T05:00:00Z');

describe('expandCalendarData', () => {
  it('reads a simple timed event with its zone', () => {
    const [e] = expandCalendarData(
      [
        cal(
          vevent(`
      UID:dentist
      SUMMARY:Dentist
      LOCATION:Main St Dental
      DTSTART;TZID=America/New_York:20261125T080000
      DTEND;TZID=America/New_York:20261125T090000`),
        ),
      ],
      NOV,
    );
    expect(e).toEqual({
      id: 'dentist|2026-11-25T13:00:00.000Z',
      title: 'Dentist',
      person: 'you',
      allDay: false,
      start: '2026-11-25T13:00:00.000Z',
      end: '2026-11-25T14:00:00.000Z',
      location: 'Main St Dental',
    });
  });

  it('keeps cleaned notes from the description, on every occurrence', () => {
    const events = expandCalendarData(
      [
        cal(
          vevent(`
      UID:swim
      SUMMARY:Swim class
      DESCRIPTION:Goggles and towel\\nhttps://swim.example/schedule
      DTSTART;TZID=America/New_York:20261103T090000
      DTEND;TZID=America/New_York:20261103T094500
      RRULE:FREQ=WEEKLY;COUNT=2`),
        ),
      ],
      NOV,
    );
    expect(events.map((e) => e.notes)).toEqual(['Goggles and towel', 'Goggles and towel']);
  });

  it('expands a weekly series with a deleted and a moved occurrence, across the DST change', () => {
    const events = expandCalendarData(
      [
        cal(
          vevent(`
        UID:yoga
        SUMMARY:Yoga
        DTSTART;TZID=America/New_York:20261021T190000
        DTEND;TZID=America/New_York:20261021T200000
        RRULE:FREQ=WEEKLY;BYDAY=WE
        EXDATE;TZID=America/New_York:20261111T190000`),
          vevent(`
        UID:yoga
        RECURRENCE-ID;TZID=America/New_York:20261118T190000
        SUMMARY:Yoga (moved)
        DTSTART;TZID=America/New_York:20261119T180000
        DTEND;TZID=America/New_York:20261119T190000`),
        ),
      ],
      NOV,
    );
    expect(events.map((e) => [e.title, e.start])).toEqual([
      ['Yoga', '2026-11-05T00:00:00.000Z'], // Nov 4, 7 PM EST (after fall-back)
      ['Yoga (moved)', '2026-11-19T23:00:00.000Z'], // Thu Nov 19, 6 PM
      ['Yoga', '2026-11-26T00:00:00.000Z'],
    ]);
  });

  it('stops a COUNT-limited series and skips occurrences outside the window', () => {
    const events = expandCalendarData(
      [
        cal(
          vevent(`
      UID:course
      SUMMARY:Course
      DTSTART;TZID=America/New_York:20261028T180000
      DTEND;TZID=America/New_York:20261028T190000
      RRULE:FREQ=WEEKLY;COUNT=3`),
        ),
      ],
      NOV,
    );
    expect(events.map((e) => e.start)).toEqual(['2026-11-04T23:00:00.000Z', '2026-11-11T23:00:00.000Z']);
  });

  it('copes with a never-ending daily series that started long ago', () => {
    const events = expandCalendarData(
      [
        cal(
          vevent(`
      UID:meds
      SUMMARY:Vitamins
      DTSTART;TZID=America/New_York:19950101T080000
      DTEND;TZID=America/New_York:19950101T081500
      RRULE:FREQ=DAILY`),
        ),
      ],
      range('2026-11-24T05:00:00Z', '2026-11-26T05:00:00Z'),
    );
    expect(events).toHaveLength(2);
    // Walks ~11,600 daily occurrences since 1995: well under a second alone, but slower when the suite runs in parallel.
  }, 20_000);

  it('reads all-day and multi-day events as local dates', () => {
    const events = expandCalendarData(
      [
        cal(
          vevent(`
        UID:trash
        SUMMARY:Trash day
        DTSTART;VALUE=DATE:20261124
        DTEND;VALUE=DATE:20261125`),
          vevent(`
        UID:trip
        SUMMARY:Trip
        DTSTART;VALUE=DATE:20261126
        DTEND;VALUE=DATE:20261129`),
          vevent(`
        UID:nodtend
        SUMMARY:Birthday
        DTSTART;VALUE=DATE:20261127`),
        ),
      ],
      NOV,
    );
    expect(events.map((e) => [e.title, e.allDay, e.start, e.end])).toEqual([
      ['Trash day', true, '2026-11-24', '2026-11-25'],
      ['Trip', true, '2026-11-26', '2026-11-29'],
      ['Birthday', true, '2026-11-27', '2026-11-28'],
    ]);
  });

  it('expands yearly all-day events (birthdays)', () => {
    const events = expandCalendarData(
      [
        cal(
          vevent(`
      UID:bday
      SUMMARY:Mom's birthday
      DTSTART;VALUE=DATE:19600112
      DTEND;VALUE=DATE:19600113
      RRULE:FREQ=YEARLY`),
        ),
      ],
      range('2027-01-10T05:00:00Z', '2027-01-20T05:00:00Z'),
    );
    expect(events.map((e) => e.start)).toEqual(['2027-01-12']);
  });

  it('treats floating times (no zone) as household time', () => {
    const [e] = expandCalendarData(
      [
        cal(
          vevent(`
      UID:float
      SUMMARY:Floating
      DTSTART:20261124T090000
      DTEND:20261124T100000`),
        ),
      ],
      NOV,
    );
    expect(e?.start).toBe('2026-11-24T14:00:00.000Z');
  });

  it('uses UTC times as given', () => {
    const [e] = expandCalendarData(
      [
        cal(
          vevent(`
      UID:utc
      SUMMARY:Call
      DTSTART:20261124T170000Z
      DTEND:20261124T173000Z`),
        ),
      ],
      NOV,
    );
    expect(e?.start).toBe('2026-11-24T17:00:00.000Z');
  });

  it('skips cancelled events and cancelled occurrences', () => {
    const events = expandCalendarData(
      [
        cal(
          vevent(`
        UID:gone
        SUMMARY:Cancelled
        STATUS:CANCELLED
        DTSTART:20261124T170000Z
        DTEND:20261124T173000Z`),
          vevent(`
        UID:weekly
        SUMMARY:Standup
        DTSTART:20261123T150000Z
        DTEND:20261123T151500Z
        RRULE:FREQ=WEEKLY;COUNT=2`),
          vevent(`
        UID:weekly
        RECURRENCE-ID:20261130T150000Z
        SUMMARY:Standup
        STATUS:CANCELLED
        DTSTART:20261130T150000Z
        DTEND:20261130T151500Z`),
        ),
      ],
      NOV,
    );
    expect(events.map((e) => e.start)).toEqual(['2026-11-23T15:00:00.000Z']);
  });

  it('shows a moved occurrence even when its series is not included', () => {
    const [e] = expandCalendarData(
      [
        cal(
          vevent(`
      UID:orphan
      RECURRENCE-ID:20261201T150000Z
      SUMMARY:Moved meeting
      DTSTART:20261125T150000Z
      DTEND:20261125T160000Z`),
        ),
      ],
      NOV,
    );
    expect(e?.title).toBe('Moved meeting');
  });

  it('names untitled events and skips unreadable data without failing the rest', () => {
    const errors: string[] = [];
    const events = expandCalendarData(
      [
        'this is not ical',
        cal(
          vevent(`
        UID:untitled
        DTSTART:20261124T170000Z
        DTEND:20261124T173000Z`),
        ),
      ],
      { ...NOV, onError: (m) => errors.push(m) },
    );
    expect(events.map((e) => e.title)).toEqual(['Untitled']);
    expect(errors).toHaveLength(1);
  });

  it('uses a real IANA TZID even when the VTIMEZONE block is missing', () => {
    const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${vevent(`
      UID:la
      SUMMARY:LA call
      DTSTART;TZID=America/Los_Angeles:20261124T090000
      DTEND;TZID=America/Los_Angeles:20261124T100000`)}\r\nEND:VCALENDAR`;
    const [e] = expandCalendarData([ics], NOV);
    expect(e?.start).toBe('2026-11-24T17:00:00.000Z');
  });
});
