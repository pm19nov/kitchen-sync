/** Decides which screen to show. Pure, so the schedule is tested without a browser. */
import { zonedParts } from './time.js';
import type { ViewName, ViewSchedule } from './types.js';

export const VIEW_ORDER: readonly ViewName[] = ['today', 'week', 'month', 'ambient'];

/** How long a view picked by hand (keyboard, later the TV remote) stays before the schedule resumes. */
export const MANUAL_HOLD_MS = 5 * 60_000;

export interface ManualChoice {
  view: ViewName;
  until: number;
}

export function scheduledView(now: Date, timeZone: string, schedule: ViewSchedule): ViewName {
  const { hour, minute } = zonedParts(now, timeZone);
  const minutes = hour * 60 + minute;
  const { week, rotation } = schedule;
  if (week && minutes >= week.from && minutes < week.to) return 'week';
  const cycle = rotation.reduce((sum, r) => sum + r.minutes, 0);
  if (cycle <= 0) return 'today';
  // Position in the loop, counted from midnight so every screen agrees and restarts don't reset it.
  let pos = minutes % cycle;
  for (const r of rotation) {
    if (pos < r.minutes) return r.view;
    pos -= r.minutes;
  }
  return 'today';
}

/** "today:3, week:1, month:1, ambient:1" → rotation entries. Throws on unknown views or bad minutes. */
export function parseRotation(value: string): { view: ViewName; minutes: number }[] {
  const entries = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (entries.length === 0) throw new Error('needs at least one view, e.g. "today:3, week:1"');
  return entries.map((entry) => {
    const m = /^([a-z]+)\s*:\s*(\d+)$/i.exec(entry);
    const view = m?.[1]?.toLowerCase() as ViewName | undefined;
    const minutes = Number(m?.[2]);
    if (!view || !VIEW_ORDER.includes(view)) throw new Error(`unknown view in "${entry}" (use ${VIEW_ORDER.join(', ')})`);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) throw new Error(`minutes must be 1–240 in "${entry}"`);
    return { view, minutes };
  });
}

export function currentView(now: Date, timeZone: string, schedule: ViewSchedule, manual: ManualChoice | null): ViewName {
  if (manual && now.getTime() < manual.until) return manual.view;
  return scheduledView(now, timeZone, schedule);
}

/** Next or previous view in the fixed order, for ◀ ▶ navigation. */
export function stepView(from: ViewName, direction: 1 | -1): ViewName {
  const i = VIEW_ORDER.indexOf(from);
  return VIEW_ORDER[(i + direction + VIEW_ORDER.length) % VIEW_ORDER.length]!;
}

/** "05:00-10:00" → { from: 300, to: 600 }; empty → null. Throws on anything else. */
export function parseHoursRange(value: string): { from: number; to: number } | null {
  const v = value.trim();
  if (!v) return null;
  const m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(v);
  if (!m) throw new Error(`expected HH:MM-HH:MM, got "${value}"`);
  const from = Number(m[1]) * 60 + Number(m[2]);
  const to = Number(m[3]) * 60 + Number(m[4]);
  if (from >= to || to > 24 * 60 || Number(m[2]) > 59 || Number(m[4]) > 59) throw new Error(`invalid range "${value}"`);
  return { from, to };
}
