/**
 * Turns a flat list of events into what the display shows for today and tomorrow.
 * Pure and time-zone aware, so it is tested in isolation.
 */
import { formatTime, formatTimeRange } from './format.js';
import type { CalendarEvent } from './types.js';
import { addDays, dateKey, isDateKey, startOfDay, zonedParts } from './time.js';

export interface AgendaItem {
  event: CalendarEvent;
  /** "All day", "9:30 AM", or "Until 3:00 PM" for an event that began on an earlier day. */
  timeLabel: string;
  /** True once a timed event has finished (the display dims these). All-day events never end early. */
  ended: boolean;
}

export interface AgendaDay {
  /** YYYY-MM-DD */
  key: string;
  items: AgendaItem[];
}

export interface Agenda {
  /** YYYY-MM-DD of "today" in the household time zone. */
  todayKey: string;
  today: AgendaItem[];
  tomorrow: AgendaItem[];
  /** Days after tomorrow that have something on, up to a week from today. */
  upcoming: AgendaDay[];
}

/** How far "Coming up" looks: today + 7 days (the server fetches through day 7). */
export const UPCOMING_LAST_DAY = 7;

interface Sortable extends AgendaItem {
  sortGroup: number;
  sortTime: number;
}

export function eventsOnDay(events: readonly CalendarEvent[], key: string, timeZone: string, now: Date): AgendaItem[] {
  const dayStart = startOfDay(key, timeZone).getTime();
  const dayEnd = startOfDay(addDays(key, 1), timeZone).getTime();
  const items: Sortable[] = [];

  for (const event of events) {
    if (event.allDay) {
      if (!isDateKey(event.start) || !isDateKey(event.end)) continue;
      // A malformed or zero-length all-day event still counts as its start day.
      const end = event.end > event.start ? event.end : addDays(event.start, 1);
      if (event.start <= key && key < end) {
        items.push({ event, timeLabel: 'All day', ended: false, sortGroup: 0, sortTime: 0 });
      }
      continue;
    }

    const start = Date.parse(event.start);
    let end = Date.parse(event.end);
    if (Number.isNaN(start)) continue;
    if (Number.isNaN(end) || end < start) end = start;

    const overlaps = end > start ? start < dayEnd && end > dayStart : start >= dayStart && start < dayEnd;
    if (!overlaps) continue;

    const ended = end <= now.getTime();
    if (start >= dayStart) {
      items.push({ event, timeLabel: formatTime(new Date(start), timeZone), ended, sortGroup: 1, sortTime: start });
    } else if (end < dayEnd) {
      items.push({ event, timeLabel: `Until ${formatTime(new Date(end), timeZone)}`, ended, sortGroup: 1, sortTime: dayStart });
    } else {
      // Spans the whole day (e.g. a timed multi-day trip): treat like all-day.
      items.push({ event, timeLabel: 'All day', ended: false, sortGroup: 0, sortTime: 0 });
    }
  }

  items.sort((a, b) => a.sortGroup - b.sortGroup || a.sortTime - b.sortTime || a.event.title.localeCompare(b.event.title));
  return items.map(({ event, timeLabel, ended }) => ({ event, timeLabel, ended }));
}

export function buildAgenda(allEvents: readonly CalendarEvent[], now: Date, timeZone: string): Agenda {
  const events = allEvents.filter((e) => e.kind !== 'meal');
  const todayKey = dateKey(now, timeZone);
  const today = eventsOnDay(events, todayKey, timeZone, now);
  const tomorrow = eventsOnDay(events, addDays(todayKey, 1), timeZone, now);

  // A trip spanning several days is listed once: on the first day it appears, not every day after.
  const shown = new Set([...today, ...tomorrow].map((i) => i.event.id));
  const upcoming: AgendaDay[] = [];
  for (let d = 2; d <= UPCOMING_LAST_DAY; d++) {
    const key = addDays(todayKey, d);
    const items = eventsOnDay(events, key, timeZone, now).filter((i) => !shown.has(i.event.id));
    items.forEach((i) => shown.add(i.event.id));
    if (items.length > 0) upcoming.push({ key, items });
  }
  return { todayKey, today, tomorrow, upcoming };
}

/** Events (not meals) for each of the given days, including empty days: the week and month views. */
export function daysWithEvents(allEvents: readonly CalendarEvent[], keys: readonly string[], timeZone: string, now: Date): AgendaDay[] {
  const events = allEvents.filter((e) => e.kind !== 'meal');
  return keys.map((key) => ({ key, items: eventsOnDay(events, key, timeZone, now) }));
}

export interface MealItem {
  /** "Breakfast", "Lunch" or "Dinner": from the time, or Dinner for an all-day entry. */
  label: string;
  title: string;
  ended: boolean;
}

/** Meals planned for a day, in order. A timed meal before 11 AM is breakfast, before 4 PM lunch. */
export function mealsOn(allEvents: readonly CalendarEvent[], key: string, timeZone: string, now: Date): MealItem[] {
  const meals = allEvents.filter((e) => e.kind === 'meal');
  return eventsOnDay(meals, key, timeZone, now).map((item) => {
    let label = 'Dinner';
    if (!item.event.allDay) {
      const hour = zonedParts(new Date(item.event.start), timeZone).hour;
      label = hour < 11 ? 'Breakfast' : hour < 16 ? 'Lunch' : 'Dinner';
    }
    return { label, title: item.event.title, ended: item.ended };
  });
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * The fuller time for an item shown on `key`: "9:30–11 AM" for a timed event that starts and ends that day,
 * "Until Sat" for a trip that runs past it, else the item's own label ("All day", "Until 3 PM", "9 PM").
 */
export function rangeLabel(item: AgendaItem, key: string, timeZone: string): string {
  const { event } = item;
  if (event.allDay) {
    const last = addDays(event.end > event.start ? event.end : addDays(event.start, 1), -1);
    if (last <= key) return item.timeLabel;
    const lastDay = new Date(`${last}T12:00:00Z`);
    // Within the week the weekday is enough; further out it needs its date ("Until Sat 12").
    const days = Math.round((lastDay.getTime() - Date.parse(`${key}T12:00:00Z`)) / 86_400_000);
    return `Until ${WEEKDAYS[lastDay.getUTCDay()]}${days >= 7 ? ` ${lastDay.getUTCDate()}` : ''}`;
  }
  const start = new Date(event.start);
  const end = new Date(event.end);
  if (item.timeLabel === 'All day' || item.timeLabel.startsWith('Until')) return item.timeLabel;
  if (Number.isNaN(end.getTime()) || end <= start || dateKey(end, timeZone) !== key) return item.timeLabel;
  return formatTimeRange(start, end, timeZone);
}

/**
 * At most `max` of a day's items, in order. When there are too many, the earliest finished ones make way first, so
 * what is still to come always shows; once everything is over, the latest ones stay.
 */
export function keepUpcoming(items: readonly AgendaItem[], max: number): AgendaItem[] {
  const extra = items.length - max;
  if (extra <= 0) return [...items];
  const drop = new Set(items.filter((i) => i.ended).slice(0, extra));
  return items.filter((i) => !drop.has(i)).slice(0, max);
}
