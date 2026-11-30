/**
 * Turns raw iCalendar data into the flat events the display shows, expanding repeating
 * events (with moved and deleted occurrences) inside a time window.
 */
import ICAL from 'ical.js';
import type { CalendarEvent, Person } from '../../../shared/types.js';
import { addDays, zonedToInstant } from '../../../shared/time.js';
import { cleanNotes } from './notes.js';

export interface ExpandOptions {
  person: Person;
  rangeStart: Date;
  rangeEnd: Date;
  /** Household zone, used for "floating" times that carry no zone of their own. */
  timezone: string;
  /** Marks every event from this source, e.g. "meal" for a meal-plan calendar. */
  kind?: 'meal';
  onError?: (message: string, err: unknown) => void;
}

/** Stop runaway rules (e.g. a daily event since 1990 with no end) from hogging the Pi. */
const MAX_ITERATIONS = 20_000;
/** An occurrence can be moved by an exception; look a little past the window so moved-in ones aren't missed. */
const LOOKAHEAD_MS = 31 * 24 * 3_600_000;

const pad = (n: number) => String(n).padStart(2, '0');
const keyOf = (t: ICAL.Time) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;

function isValidZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function toInstant(t: ICAL.Time, householdZone: string): Date {
  const zone = t.zone;
  const floating = !zone || zone === ICAL.Timezone.localTimezone || zone.tzid === 'floating';
  if (!floating) return t.toJSDate();
  // No usable zone data: use the TZID name if it's a real IANA zone, else household time.
  const named = (t as unknown as { timezone?: string }).timezone;
  const tz = named && isValidZone(named) ? named : householdZone;
  return zonedToInstant(keyOf(t), t.hour, t.minute, tz);
}

interface Occurrence {
  uid: string;
  title: string;
  location: string | null;
  notes: string | null;
  start: ICAL.Time;
  end: ICAL.Time | null;
}

function toEvent(o: Occurrence, opts: ExpandOptions): CalendarEvent | null {
  let start: string;
  let end: string;
  let startMs: number;
  let endMs: number;

  if (o.start.isDate) {
    start = keyOf(o.start);
    end = o.end?.isDate ? keyOf(o.end) : addDays(start, 1);
    if (end <= start) end = addDays(start, 1);
    startMs = zonedToInstant(start, 0, 0, opts.timezone).getTime();
    endMs = zonedToInstant(end, 0, 0, opts.timezone).getTime();
  } else {
    const s = toInstant(o.start, opts.timezone);
    const e = o.end ? toInstant(o.end, opts.timezone) : s;
    startMs = s.getTime();
    endMs = Math.max(e.getTime(), startMs);
    start = new Date(startMs).toISOString();
    end = new Date(endMs).toISOString();
  }

  const inRange =
    endMs > startMs
      ? startMs < opts.rangeEnd.getTime() && endMs > opts.rangeStart.getTime()
      : startMs >= opts.rangeStart.getTime() && startMs < opts.rangeEnd.getTime();
  if (!inRange) return null;

  return {
    // UID + start identifies one occurrence; the same event seen via two accounts gets the same id.
    id: `${o.uid}|${start}`,
    title: o.title,
    person: opts.person,
    allDay: o.start.isDate,
    start,
    end,
    ...(o.location ? { location: o.location } : {}),
    ...(o.notes ? { notes: o.notes } : {}),
    ...(opts.kind ? { kind: opts.kind } : {}),
  };
}

const cancelled = (c: ICAL.Component) => String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED';
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Cleans each event's notes once: every occurrence of a series shares its master's (or its exception's) text. */
function notesCache(): (event: ICAL.Event) => string | null {
  const seen = new Map<ICAL.Event, string | null>();
  return (event) => {
    if (!seen.has(event)) seen.set(event, cleanNotes(event.description));
    return seen.get(event) ?? null;
  };
}

function expandOne(vcalendar: ICAL.Component, opts: ExpandOptions, out: CalendarEvent[]): void {
  const notesOf = notesCache();
  for (const tz of vcalendar.getAllSubcomponents('vtimezone')) {
    const tzid = text(tz.getFirstPropertyValue('tzid'));
    if (tzid && !ICAL.TimezoneService.has(tzid)) ICAL.TimezoneService.register(new ICAL.Timezone(tz));
  }

  const vevents = vcalendar.getAllSubcomponents('vevent');
  const masters = vevents.filter((v) => !v.hasProperty('recurrence-id'));
  const overrides = vevents.filter((v) => v.hasProperty('recurrence-id'));
  const masterUids = new Set(masters.map((m) => text(m.getFirstPropertyValue('uid'))));

  const push = (o: Occurrence) => {
    const e = toEvent(o, opts);
    if (e) out.push(e);
  };

  for (const vevent of masters) {
    if (cancelled(vevent)) continue;
    const event = new ICAL.Event(vevent);
    const uid = event.uid || 'no-uid';
    for (const o of overrides) if (text(o.getFirstPropertyValue('uid')) === event.uid) event.relateException(o);

    if (!event.isRecurring()) {
      push({
        uid,
        title: event.summary?.trim() || 'Untitled',
        location: event.location?.trim() || null,
        notes: notesOf(event),
        start: event.startDate,
        end: event.endDate,
      });
      continue;
    }

    const stopAt = opts.rangeEnd.getTime() + LOOKAHEAD_MS;
    const it = event.iterator();
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const next = it.next();
      if (!next) break;
      if (toInstant(next, opts.timezone).getTime() > stopAt) break;
      const d = event.getOccurrenceDetails(next);
      if (cancelled(d.item.component)) continue;
      push({
        uid,
        title: d.item.summary?.trim() || 'Untitled',
        location: d.item.location?.trim() || null,
        notes: notesOf(d.item),
        start: d.startDate,
        end: d.endDate,
      });
      if (i === MAX_ITERATIONS - 1) opts.onError?.(`calendar: stopped expanding "${uid}" after ${MAX_ITERATIONS} occurrences`, null);
    }
  }

  // A moved occurrence can arrive without its series (e.g. the series is outside the query window).
  for (const vevent of overrides) {
    if (cancelled(vevent) || masterUids.has(text(vevent.getFirstPropertyValue('uid')))) continue;
    const event = new ICAL.Event(vevent);
    push({
      uid: event.uid || 'no-uid',
      title: event.summary?.trim() || 'Untitled',
      location: event.location?.trim() || null,
      notes: notesOf(event),
      start: event.startDate,
      end: event.endDate,
    });
  }
}

/** Expands every calendar object; a malformed one is reported and skipped, never fatal. */
export function expandCalendarData(icsTexts: readonly string[], opts: ExpandOptions): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const ics of icsTexts) {
    try {
      expandOne(new ICAL.Component(ICAL.parse(ics)), opts, out);
    } catch (err) {
      opts.onError?.('calendar: skipping an event that could not be read', err);
    }
  }
  return out;
}
