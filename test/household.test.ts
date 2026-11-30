import { describe, expect, it } from 'vitest';
import type { CalendarClient, CalendarInfo } from '../server/src/calendar/caldav.js';
import { calendarWindow, classify, fetchHouseholdEvents, withoutNotesIf } from '../server/src/calendar/household.js';

const NY = 'America/New_York';
const NOW = new Date('2026-11-24T15:00:00Z');

const ics = (uid: string, title: string, start = '20261124T170000Z') =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${title}\r\nDTSTART:${start}\r\nDTEND:${start.replace('T17', 'T18')}\r\nEND:VEVENT\r\nEND:VCALENDAR`;

function client(username: string, calendars: Record<string, string[]>, fail = false): CalendarClient & { asked: string[] } {
  const asked: string[] = [];
  return {
    username,
    asked,
    listCalendars: async () => {
      if (fail) throw new Error('Apple rejected the app-specific password');
      return Object.keys(calendars).map((name): CalendarInfo => ({ url: `https://x/${username}/${name}`, name, color: null }));
    },
    fetchCalendarData: async (url) => {
      const name = url.split('/').pop()!;
      asked.push(name);
      return calendars[name] ?? [];
    },
  };
}

describe('classify', () => {
  const rules = { hidden: ['Work'], family: ['Family', 'Home'] };
  it('hides, marks family or meals, or keeps the owner, ignoring case', () => {
    expect(classify('meals', 'you', { ...rules, meals: ['Meals'] })).toBe('meals');
    expect(classify('work', 'you', rules)).toBe('hidden');
    expect(classify(' HOME ', 'partner', rules)).toBe('family');
    expect(classify('Gym', 'partner', rules)).toBe('partner');
  });
  it("colours the kids' calendars as kids, from either account", () => {
    expect(classify('school', 'you', { ...rules, kids: ['School'] })).toBe('kids');
    expect(classify('SCHOOL', 'partner', { ...rules, kids: ['School'] })).toBe('kids');
  });
});

describe('calendarWindow', () => {
  it('starts at the month grid for either week start (Mon Oct 26), and runs through the grid 6 months ahead', () => {
    const { start, end } = calendarWindow(NOW, NY);
    expect(start.toISOString()).toBe('2026-10-26T04:00:00.000Z'); // midnight EDT, before the clocks fell back
    // May 2027's grid ends Sun Jun 6 (Sunday-first) or Mon Jun 7 (Monday-first); midnight EDT.
    expect(end.toISOString()).toBe('2027-06-07T04:00:00.000Z');
  });

  it('moves along with the month', () => {
    const { end } = calendarWindow(new Date('2026-12-01T15:00:00Z'), NY);
    expect(end.toISOString()).toBe('2027-07-05T04:00:00.000Z'); // June 2027's grids end Jul 4 / Jul 5
  });
});

describe('fetchHouseholdEvents', () => {
  it('merges both accounts, colouring each person and skipping hidden calendars without fetching them', async () => {
    const you = client('you', { Personal: [ics('a', 'Dentist')], Work: [ics('w', 'Standup')] });
    const partner = client('partner', { Gym: [ics('b', 'Yoga', '20261125T170000Z')] });
    const events = await fetchHouseholdEvents(
      [
        { person: 'you', client: you },
        { person: 'partner', client: partner },
      ],
      { hidden: ['Work'], family: [] },
      NOW,
      NY,
    );
    expect(events.map((e) => [e.title, e.person])).toEqual([
      ['Dentist', 'you'],
      ['Yoga', 'partner'],
    ]);
    expect(you.asked).toEqual(['Personal']);
  });

  it('shows a shared calendar once, as family', async () => {
    const shared = [ics('s', 'Dinner with friends')];
    const events = await fetchHouseholdEvents(
      [
        { person: 'you', client: client('you', { Shared: shared }) },
        { person: 'partner', client: client('partner', { Shared: shared }) },
      ],
      { hidden: [], family: [] },
      NOW,
      NY,
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.person).toBe('family');
  });

  it('marks events from a meals calendar as meals', async () => {
    const events = await fetchHouseholdEvents(
      [{ person: 'you', client: client('you', { Meals: [ics('m', 'Pav bhaji')] }) }],
      { hidden: [], family: [], meals: ['Meals'] },
      NOW,
      NY,
    );
    expect(events[0]).toMatchObject({ title: 'Pav bhaji', person: 'family', kind: 'meal' });
  });

  it('uses the family colour for calendars named in CALENDARS_FAMILY', async () => {
    const events = await fetchHouseholdEvents(
      [{ person: 'you', client: client('you', { Family: [ics('f', 'Pediatrician')] }) }],
      { hidden: [], family: ['family'] },
      NOW,
      NY,
    );
    expect(events[0]?.person).toBe('family');
  });

  it('fails as a whole if one account fails, so the display keeps the last complete list', async () => {
    await expect(
      fetchHouseholdEvents(
        [
          { person: 'you', client: client('you', { Personal: [ics('a', 'x')] }) },
          { person: 'partner', client: client('partner', {}, true) },
        ],
        { hidden: [], family: [] },
        NOW,
        NY,
      ),
    ).rejects.toThrow(/app-specific password/);
  });
});

describe('withoutNotesIf', () => {
  const e = { id: 'a', title: 'Dentist', person: 'you' as const, allDay: false, start: 's', end: 'e', notes: 'Bring the card' };
  it('drops notes only when EVENT_NOTES is off', () => {
    expect(withoutNotesIf(false, [e])[0]).toEqual(e);
    expect(withoutNotesIf(true, [e])[0]).not.toHaveProperty('notes');
  });
});
