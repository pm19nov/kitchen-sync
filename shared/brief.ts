/**
 * "What matters right now": the part of the day, the next thing on, and countdowns to the days the family
 * looks forward to. Pure and rule-based, so it works offline and is tested in isolation.
 */
import { type Agenda, type AgendaItem, eventsOnDay } from './agenda.js';
import type { CalendarEvent } from './types.js';
import { addDays, dateKey, zonedParts } from './time.js';

export type DayPhase = 'morning' | 'day' | 'evening' | 'night';

/** Night hours as minutes after midnight (household time); `from` may be after `to` (overnight). */
export interface NightHours {
  from: number;
  to: number;
}

/** The default night: 10 PM to 5 AM. When Ourglass controls the TV, night is from TV off to TV on instead. */
export const DEFAULT_NIGHT: NightHours = { from: 22 * 60, to: 5 * 60 };

/** Night (dim, clock only) during `night`; otherwise 5–11 AM morning, 11 AM–5 PM day, and evening after 5 PM. */
export function dayPhase(now: Date, timeZone: string, night: NightHours = DEFAULT_NIGHT): DayPhase {
  const { hour, minute } = zonedParts(now, timeZone);
  const m = hour * 60 + minute;
  const isNight = night.from <= night.to ? m >= night.from && m < night.to : m >= night.from || m < night.to;
  if (isNight) return 'night';
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'day';
  // Evening runs until night begins (or through to the morning if night is short).
  return hour >= 17 || hour < 5 ? 'evening' : 'morning';
}

export function daysBetween(fromKey: string, toKey: string): number {
  const utc = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
  return Math.round((utc(toKey) - utc(fromKey)) / 86_400_000);
}

/** Festivals the family celebrates get a warm accent on screen. */
const FESTIVAL_WORDS = [
  'diwali',
  'lakshmi pujan',
  'padwa',
  'bhaubeej',
  'narak chaturdashi',
  'ganesh',
  'gokulashtami',
  'holi',
  'dasara',
  'ghatasthapana',
  'sankranti',
  'shivratri',
  'ram navami',
  'raksha bandhan',
  'narali',
  'shivaji jayanti',
  'maharashtra din',
];

export function isFestival(title: string): boolean {
  const t = title.toLowerCase();
  return FESTIVAL_WORDS.some((w) => t.includes(w));
}

/** Holidays that aren't worth a countdown. */
const NOT_COUNTED = /daylight saving|election day|first day of|tax day|^\s*$/i;

export interface Countdown {
  title: string;
  /** YYYY-MM-DD the day starts. */
  key: string;
  days: number;
  festival: boolean;
}

/**
 * The next all-day family days (holidays, festivals, trips) after today, soonest first,
 * one per title. Personal all-day reminders ("Recycling pickup") are left out: only family days count.
 */
export function countdowns(
  events: readonly CalendarEvent[],
  now: Date,
  timeZone: string,
  { limit = 3, horizonDays = 60 } = {},
): Countdown[] {
  const todayKey = dateKey(now, timeZone);
  const seen = new Set<string>();
  return events
    .filter((e) => e.allDay && e.kind !== 'meal' && e.person === 'family' && !NOT_COUNTED.test(e.title))
    .map((e) => ({ title: e.title, key: e.start, days: daysBetween(todayKey, e.start), festival: isFestival(e.title) }))
    .filter((c) => c.days >= 1 && c.days <= horizonDays)
    .sort((a, b) => a.days - b.days || a.title.localeCompare(b.title))
    .filter((c) => (seen.has(c.title) ? false : (seen.add(c.title), true)))
    .slice(0, limit);
}

export interface NextUp {
  item: AgendaItem;
  /** Whole minutes until it starts (0 = starting now). */
  minutes: number;
}

/** The next timed event today that hasn't started yet, if it is within `withinMinutes`. */
export function nextUp(agenda: Agenda, now: Date, withinMinutes = 90): NextUp | null {
  for (const item of agenda.today) {
    if (item.event.allDay) continue;
    const start = Date.parse(item.event.start);
    if (start < now.getTime()) continue;
    const minutes = Math.floor((start - now.getTime()) / 60_000);
    return minutes <= withinMinutes ? { item, minutes } : null;
  }
  return null;
}

/** "in 25 min", "in 1 hr 10 min", "now". */
export function formatIn(minutes: number): string {
  if (minutes <= 0) return 'now';
  if (minutes < 60) return `in ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `in ${h} hr${m ? ` ${m} min` : ''}`;
}

/** The days after today with something on, for the 7-day glance strips. */
export function weekGlance(
  events: readonly CalendarEvent[],
  now: Date,
  timeZone: string,
  days = 6,
): { key: string; items: AgendaItem[] }[] {
  const todayKey = dateKey(now, timeZone);
  const plain = events.filter((e) => e.kind !== 'meal');
  return Array.from({ length: days }, (_, i) => {
    const key = addDays(todayKey, i + 1);
    return { key, items: eventsOnDay(plain, key, timeZone, now) };
  });
}
