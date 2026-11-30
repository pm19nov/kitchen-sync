/**
 * Display formatting: US English, household time zone, 12- or 24-hour clock (CLOCK_FORMAT).
 * The clock format is a display-wide preference, set once from the server's config.
 */
import type { ClockFormat } from './types.js';

const cache = new Map<string, Intl.DateTimeFormat>();
let clockFormat: ClockFormat = '12h';

/** Sets the clock format used by every time shown (call when the config arrives). */
export function setClockFormat(format: ClockFormat): void {
  clockFormat = format;
}

function fmt(timeZone: string, key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const id = `${timeZone}|${key}`;
  let f = cache.get(id);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, ...options });
    cache.set(id, f);
  }
  return f;
}

/** The big clock: `{ time: "7:42", period: "AM" }`, or `{ time: "19:42", period: "" }` on a 24-hour clock. */
export function formatClock(date: Date, timeZone: string): { time: string; period: string } {
  const h24 = clockFormat === '24h';
  const parts = fmt(
    timeZone,
    h24 ? 'clock24' : 'clock12',
    h24 ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { hour: 'numeric', minute: '2-digit', hour12: true },
  ).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { time: `${get('hour')}:${get('minute')}`, period: h24 ? '' : get('dayPeriod').toUpperCase() };
}

/** "9:30 AM" or "09:30". Built from parts so ICU's narrow no-break space never leaks into the UI. */
export function formatTime(date: Date, timeZone: string): string {
  const { time, period } = formatClock(date, timeZone);
  return period ? `${time} ${period}` : time;
}

/**
 * "9:30–11 AM", "11:30 AM–1 PM" or "09:30–11:00": a start and end on one clock, with the period said once
 * when both share it and ":00" dropped on a 12-hour clock (big type on a TV, fewer characters).
 */
export function formatTimeRange(start: Date, end: Date, timeZone: string): string {
  const a = formatClock(start, timeZone);
  const b = formatClock(end, timeZone);
  if (!a.period) return `${a.time}–${b.time}`;
  const short = (t: string) => t.replace(/:00$/, '');
  return a.period === b.period
    ? `${short(a.time)}–${short(b.time)} ${b.period}`
    : `${short(a.time)} ${a.period}–${short(b.time)} ${b.period}`;
}

/** Temperatures are shown rounded with a degree sign: "48°" (the unit is the household's, never mixed). */
export function formatTemp(degrees: number): string {
  return `${Math.round(degrees)}°`;
}
