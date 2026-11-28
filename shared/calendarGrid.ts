/** Day ranges for the week and month views. Month weeks start on Sunday (0) or Monday (1). */
import type { WeekStart } from './types.js';
import { addDays, weekday } from './time.js';

/** Today and the following days, e.g. 7 keys for a rolling week. */
export function rollingDays(todayKey: string, count = 7): string[] {
  return Array.from({ length: count }, (_, i) => addDays(todayKey, i));
}

export interface MonthGrid {
  /** YYYY-MM of the month shown. */
  month: string;
  /** Rows of 7 day keys, starting on the week-start day, padded with days from the neighbouring months. */
  weeks: string[][];
  /** First day shown (inclusive) and the day after the last one shown (exclusive). */
  start: string;
  end: string;
}

export function monthGrid(anyDayKey: string, weekStart: WeekStart = 0): MonthGrid {
  const month = anyDayKey.slice(0, 7);
  const first = `${month}-01`;
  const start = addDays(first, -((weekday(first) - weekStart + 7) % 7));
  const weeks: string[][] = [];
  let day = start;
  do {
    const row = rollingDays(day, 7);
    weeks.push(row);
    day = addDays(day, 7);
  } while (day.slice(0, 7) === month);
  return { month, weeks, start, end: day };
}

/** Column headers for a week starting on `weekStart`, from a Sunday-first list of names. */
export function weekdayOrder<T>(sundayFirst: readonly T[], weekStart: WeekStart): T[] {
  return [...sundayFirst.slice(weekStart), ...sundayFirst.slice(0, weekStart)];
}
