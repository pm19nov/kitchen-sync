import { describe, expect, it } from 'vitest';
import { buildAgenda } from '../shared/agenda.js';
import { countdowns, dayPhase, formatIn, isFestival, nextUp } from '../shared/brief.js';
import type { CalendarEvent } from '../shared/types.js';

const NY = 'America/New_York';
let n = 0;
const timed = (title: string, start: string, end: string): CalendarEvent => ({
  id: `b${n++}`,
  title,
  person: 'you',
  allDay: false,
  start,
  end,
});
const allDay = (title: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: `b${n++}`,
  title,
  person: 'family',
  allDay: true,
  start,
  end,
  ...extra,
});

// Tue Nov 24, 2026 (EST = UTC-5).
const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 10, 24, hour + 5, minute));

describe('dayPhase', () => {
  it('splits the day into morning, day, evening and night', () => {
    expect([at(4), at(5), at(10, 59), at(11), at(17), at(21, 59), at(22)].map((d) => dayPhase(d, NY))).toEqual([
      'night',
      'morning',
      'morning',
      'day',
      'evening',
      'evening',
      'night',
    ]);
  });
});

describe('countdowns', () => {
  it('lists family days after today, soonest first, once per title, skipping noise', () => {
    const events = [
      allDay('Thanksgiving Day', '2026-11-26', '2026-11-27'),
      allDay('Daylight Saving Time ends', '2026-11-25', '2026-11-26'),
      allDay('Recycling pickup', '2026-11-25', '2026-11-26', { person: 'you' }),
      allDay('Today thing', '2026-11-24', '2026-11-25'),
      allDay('Lakshmi Pujan', '2027-10-29', '2027-10-30'),
      allDay('Christmas Day', '2026-12-25', '2026-12-26'),
      allDay('Christmas Day', '2026-12-25', '2026-12-26'),
      allDay('Pav bhaji', '2026-11-27', '2026-11-28', { kind: 'meal' }),
    ];
    expect(countdowns(events, at(9), NY)).toEqual([
      { title: 'Thanksgiving Day', key: '2026-11-26', days: 2, festival: false },
      { title: 'Christmas Day', key: '2026-12-25', days: 31, festival: false },
    ]);
  });

  it('marks festivals', () => {
    expect(isFestival('Lakshmi Pujan')).toBe(true);
    expect(isFestival('Narali Purnima · Raksha Bandhan')).toBe(true);
    expect(isFestival('Thanksgiving Day')).toBe(false);
  });
});

describe('nextUp', () => {
  const events = [
    timed('Breakfast', '2026-11-24T13:00:00Z', '2026-11-24T14:00:00Z'), // 8 AM
    timed('Swim class', '2026-11-24T14:00:00Z', '2026-11-24T14:45:00Z'), // 9 AM
  ];
  it('finds the next event that has not started, within the window', () => {
    const next = nextUp(buildAgenda(events, at(8, 35), NY), at(8, 35));
    expect(next?.item.event.title).toBe('Swim class');
    expect(next?.minutes).toBe(25);
  });
  it('is null when the next event is too far off', () => {
    expect(nextUp(buildAgenda(events, at(6), NY), at(6), 60)).toBeNull();
  });
  it('formats the wait', () => {
    expect([0, 25, 60, 70].map(formatIn)).toEqual(['now', 'in 25 min', 'in 1 hr', 'in 1 hr 10 min']);
  });
});

describe('dayPhase with the TV schedule', () => {
  const tvNight = { from: 22 * 60 + 30, to: 6 * 60 + 30 }; // TV off 22:30, on 06:30
  const at = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 29, h + 5, m)); // New York in November (UTC-5)
  it('stays a full evening display until the TV switches off, and night until it switches on', () => {
    expect(dayPhase(at(22, 15), NY, tvNight)).toBe('evening');
    expect(dayPhase(at(22, 30), NY, tvNight)).toBe('night');
    expect(dayPhase(at(6, 0), NY, tvNight)).toBe('night');
    expect(dayPhase(at(6, 30), NY, tvNight)).toBe('morning');
  });
});
