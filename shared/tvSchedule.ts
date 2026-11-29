/**
 * When to switch the TV on and off (HDMI-CEC). Pure, so it is tested without a TV.
 *
 * - At the "on" time the TV is woken, at the "off" time it is put to standby: **once each**, so someone who turns the
 *   TV on at night to watch something isn't switched off again a minute later.
 * - A time missed by a few minutes (the Pi was restarting) is still acted on, up to CATCH_UP_MINUTES late.
 * - When Ourglass starts during the "on" hours (after a reboot or power cut), the TV is woken: the Hisense and many other
 *   TVs switch themselves off when the HDMI signal disappears during a reboot.
 */
import { dateKey, zonedParts } from './time.js';

export interface TvSchedule {
  /** Minutes after midnight (household time), or null for no automatic switch-on. */
  onAt: number | null;
  /** Minutes after midnight, or null for no automatic switch-off. */
  offAt: number | null;
}

export interface TvScheduleState {
  /** YYYY-MM-DD on which each action last ran. */
  lastOn: string | null;
  lastOff: string | null;
}

export const CATCH_UP_MINUTES = 5;

/** "06:30" → 390; empty → null. Throws on anything else. */
export function parseClockTime(value: string): number | null {
  const v = value.trim();
  if (!v) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(v);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`expected HH:MM (24-hour), got "${value}"`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Is `minutes` inside the "on" hours? (Handles an off time after midnight, e.g. on 18:00, off 01:00.) */
export function withinOnHours(minutes: number, s: TvSchedule): boolean {
  if (s.onAt === null || s.offAt === null) return s.onAt !== null && minutes >= s.onAt;
  return s.onAt < s.offAt ? minutes >= s.onAt && minutes < s.offAt : minutes >= s.onAt || minutes < s.offAt;
}

const due = (minutes: number, at: number | null) => at !== null && (minutes - at + 1440) % 1440 < CATCH_UP_MINUTES;

/** What to do this minute (checked every minute), and the state to remember. */
export function tvAction(
  now: Date,
  timeZone: string,
  schedule: TvSchedule,
  state: TvScheduleState,
): { action: 'on' | 'off' | null; state: TvScheduleState } {
  const { hour, minute } = zonedParts(now, timeZone);
  const minutes = hour * 60 + minute;
  const today = dateKey(now, timeZone);
  if (due(minutes, schedule.offAt) && state.lastOff !== today) return { action: 'off', state: { ...state, lastOff: today } };
  if (due(minutes, schedule.onAt) && state.lastOn !== today) return { action: 'on', state: { ...state, lastOn: today } };
  return { action: null, state };
}

/** On start-up: wake the TV if it's within the "on" hours (a reboot may have switched it off). */
export function wakeOnStart(now: Date, timeZone: string, schedule: TvSchedule): boolean {
  const { hour, minute } = zonedParts(now, timeZone);
  return withinOnHours(hour * 60 + minute, schedule);
}
