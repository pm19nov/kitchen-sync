import { describe, expect, it } from 'vitest';
import { type AgendaItem, buildAgenda, eventsOnDay, keepUpcoming, rangeLabel } from '../shared/agenda.js';
import type { CalendarEvent } from '../shared/types.js';

const NY = 'America/New_York';
let n = 0;
const timed = (title: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: `e${n++}`,
  title,
  person: 'you',
  allDay: false,
  start,
  end,
  ...extra,
});
const allDay = (title: string, start: string, end: string): CalendarEvent => ({
  id: `e${n++}`,
  title,
  person: 'family',
  allDay: true,
  start,
  end,
});

// 10:00 AM EST on Tue Nov 24, 2026.
const NOW = new Date('2026-11-24T15:00:00Z');

describe('buildAgenda', () => {
  it('splits today and tomorrow in the household zone and sorts them', () => {
    const events = [
      timed('Dinner', '2026-11-24T23:30:00Z', '2026-11-25T02:00:00Z'), // 6:30 PM
      timed('Breakfast', '2026-11-24T13:00:00Z', '2026-11-24T14:00:00Z'), // 8:00 AM, ended
      allDay('Trash day', '2026-11-24', '2026-11-25'),
      timed('Late call', '2026-11-25T03:00:00Z', '2026-11-25T03:30:00Z'), // 10 PM on the 24th locally
      timed('Dentist', '2026-11-25T13:00:00Z', '2026-11-25T14:00:00Z'), // tomorrow 8 AM
    ];
    const agenda = buildAgenda(events, NOW, NY);
    expect(agenda.todayKey).toBe('2026-11-24');
    expect(agenda.today.map((i) => [i.timeLabel, i.event.title, i.ended])).toEqual([
      ['All day', 'Trash day', false],
      ['8:00 AM', 'Breakfast', true],
      ['6:30 PM', 'Dinner', false],
      ['10:00 PM', 'Late call', false],
    ]);
    expect(agenda.tomorrow.map((i) => i.event.title)).toEqual(['Dentist']);
  });

  it('rolls over to the next day at local midnight, not UTC midnight', () => {
    const lateEvening = new Date('2026-11-25T04:30:00Z'); // 11:30 PM on the 24th
    expect(buildAgenda([], lateEvening, NY).todayKey).toBe('2026-11-24');
  });
});

describe('eventsOnDay', () => {
  it('shows multi-day all-day events on every day, with an exclusive end', () => {
    const trip = allDay('Trip', '2026-11-23', '2026-11-26');
    expect(eventsOnDay([trip], '2026-11-22', NY, NOW)).toHaveLength(0);
    expect(eventsOnDay([trip], '2026-11-23', NY, NOW)).toHaveLength(1);
    expect(eventsOnDay([trip], '2026-11-25', NY, NOW)).toHaveLength(1);
    expect(eventsOnDay([trip], '2026-11-26', NY, NOW)).toHaveLength(0);
  });

  it('treats a zero-length all-day event as its start day', () => {
    expect(eventsOnDay([allDay('Odd', '2026-11-24', '2026-11-24')], '2026-11-24', NY, NOW)).toHaveLength(1);
  });

  it('labels a timed event that started yesterday as "Until …"', () => {
    const overnight = timed('Night shift', '2026-11-24T03:00:00Z', '2026-11-24T12:00:00Z'); // 10 PM → 7 AM
    const [item] = eventsOnDay([overnight], '2026-11-24', NY, NOW);
    expect(item?.timeLabel).toBe('Until 7:00 AM');
    expect(item?.ended).toBe(true);
  });

  it('treats a timed event spanning the whole day as all-day', () => {
    const conf = timed('Conference', '2026-11-23T14:00:00Z', '2026-11-26T22:00:00Z');
    expect(eventsOnDay([conf], '2026-11-24', NY, NOW)[0]?.timeLabel).toBe('All day');
  });

  it('does not show an event ending exactly at midnight on the next day', () => {
    const toMidnight = timed('Party', '2026-11-25T01:00:00Z', '2026-11-25T05:00:00Z'); // 8 PM → 12 AM
    expect(eventsOnDay([toMidnight], '2026-11-24', NY, NOW)).toHaveLength(1);
    expect(eventsOnDay([toMidnight], '2026-11-25', NY, NOW)).toHaveLength(0);
  });

  it('keeps zero-length (reminder-style) events on their day', () => {
    const ping = timed('Ping', '2026-11-24T17:00:00Z', '2026-11-24T17:00:00Z');
    const [item] = eventsOnDay([ping], '2026-11-24', NY, NOW);
    expect(item?.timeLabel).toBe('12:00 PM');
    expect(item?.ended).toBe(false);
  });

  it('skips events with unparseable dates instead of crashing', () => {
    const bad = [timed('Bad', 'not a date', 'also not'), allDay('Bad all-day', '24/11/2026', '25/11/2026')];
    expect(eventsOnDay(bad, '2026-11-24', NY, NOW)).toEqual([]);
  });

  it('handles the 25-hour day when clocks fall back', () => {
    // 2026-11-01: 1:00–2:00 AM happens twice. 11:30 PM local is 04:30Z (after the change, EST).
    const late = timed('Late', '2026-11-02T04:30:00Z', '2026-11-02T04:45:00Z');
    const [item] = eventsOnDay([late], '2026-11-01', NY, new Date('2026-11-01T12:00:00Z'));
    expect(item?.timeLabel).toBe('11:30 PM');
  });

  it('handles the 23-hour day when clocks spring forward', () => {
    const morning = timed('Brunch', '2026-03-08T15:00:00Z', '2026-03-08T16:00:00Z'); // 11 AM EDT
    expect(eventsOnDay([morning], '2026-03-08', NY, NOW)[0]?.timeLabel).toBe('11:00 AM');
  });
});

describe('upcoming', () => {
  it('lists days after tomorrow that have events, up to a week ahead, skipping empty days', () => {
    const events = [
      allDay('Thanksgiving Day', '2026-11-26', '2026-11-27'), // Thu, day +2
      timed('Swim class', '2026-11-28T14:00:00Z', '2026-11-28T14:45:00Z'), // Sat 9 AM, day +4
      allDay('Black Friday', '2026-11-27', '2026-11-28'), // Fri, day +3
      timed('Too far', '2026-12-02T14:00:00Z', '2026-12-02T15:00:00Z'), // day +8
      timed('Tomorrow thing', '2026-11-25T14:00:00Z', '2026-11-25T15:00:00Z'),
    ];
    const { upcoming } = buildAgenda(events, NOW, NY);
    expect(upcoming.map((d) => [d.key, d.items.map((i) => `${i.timeLabel} ${i.event.title}`)])).toEqual([
      ['2026-11-26', ['All day Thanksgiving Day']],
      ['2026-11-27', ['All day Black Friday']],
      ['2026-11-28', ['9:00 AM Swim class']],
    ]);
  });

  it('shows a multi-day trip once, on its first day, and not again if already shown tomorrow', () => {
    const trip = allDay('Trip', '2026-11-27', '2026-11-30');
    expect(buildAgenda([trip], NOW, NY).upcoming.map((d) => d.key)).toEqual(['2026-11-27']);
    const startsTomorrow = allDay('Visit', '2026-11-25', '2026-11-28');
    const agenda = buildAgenda([startsTomorrow], NOW, NY);
    expect(agenda.tomorrow).toHaveLength(1);
    expect(agenda.upcoming).toEqual([]);
  });

  it('includes the last day of the week window', () => {
    const lastDay = timed('Day seven', '2026-12-01T14:00:00Z', '2026-12-01T15:00:00Z'); // Tue Dec 1
    expect(buildAgenda([lastDay], NOW, NY).upcoming.map((d) => d.key)).toEqual(['2026-12-01']);
  });
});

describe('rangeLabel', () => {
  const on = (e: CalendarEvent, key: string) => rangeLabel(eventsOnDay([e], key, NY, NOW)[0]!, key, NY);

  it('gives a timed event its start and end', () => {
    expect(on(timed('Dentist', '2026-11-25T13:00:00Z', '2026-11-25T14:00:00Z'), '2026-11-25')).toBe('8–9 AM');
  });

  it('keeps the start alone when there is no end, or it ends on another day', () => {
    expect(on(timed('Reminder', '2026-11-25T13:00:00Z', '2026-11-25T13:00:00Z'), '2026-11-25')).toBe('8:00 AM');
    expect(on(timed('Red-eye', '2026-11-26T03:00:00Z', '2026-11-26T14:00:00Z'), '2026-11-25')).toBe('10:00 PM');
    expect(on(timed('Red-eye', '2026-11-26T03:00:00Z', '2026-11-26T14:00:00Z'), '2026-11-26')).toBe('Until 9:00 AM');
  });

  it('says how long a trip lasts, until its last day', () => {
    const trip = allDay('Weekend trip', '2026-11-27', '2026-11-30');
    expect(on(trip, '2026-11-27')).toBe('Until Sun');
    expect(on(trip, '2026-11-29')).toBe('All day');
    expect(on(allDay('Recycling', '2026-11-25', '2026-11-26'), '2026-11-25')).toBe('All day');
  });

  it('adds the date when the last day is a week or more away', () => {
    const fortnight = allDay('Trip to Pune', '2026-11-30', '2026-12-13');
    expect(on(fortnight, '2026-11-30')).toBe('Until Sat 12');
    expect(on(fortnight, '2026-12-06')).toBe('Until Sat');
  });
});

describe('keepUpcoming', () => {
  const item = (title: string, ended: boolean): AgendaItem => ({ event: timed(title, 'x', 'x'), timeLabel: '', ended });
  const titles = (items: AgendaItem[]) => items.map((i) => i.event.title);

  it('keeps everything when it fits', () => {
    expect(titles(keepUpcoming([item('a', true), item('b', false)], 4))).toEqual(['a', 'b']);
  });

  it('lets the earliest finished events make way for what is still to come', () => {
    const day = [item('a', true), item('b', true), item('c', true), item('d', false), item('e', false)];
    expect(titles(keepUpcoming(day, 4))).toEqual(['b', 'c', 'd', 'e']);
  });

  it('keeps the latest when everything is over, instead of nothing', () => {
    const day = ['a', 'b', 'c', 'd', 'e'].map((t) => item(t, true));
    expect(titles(keepUpcoming(day, 4))).toEqual(['b', 'c', 'd', 'e']);
  });
});
