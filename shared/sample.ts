/**
 * Sample events relative to "now": shown until a calendar is configured, and added by ?demo=1.
 * They exercise the cases the display must handle: timed, all-day, multi-day and ended events, long titles,
 * locations and notes.
 */
import type { CalendarEvent } from './types.js';
import { addDays, dateKey, zonedToInstant } from './time.js';

export function sampleEvents(now: Date, timeZone: string): CalendarEvent[] {
  const today = dateKey(now, timeZone);
  const tomorrow = addDays(today, 1);
  const at = (key: string, h: number, m = 0) => zonedToInstant(key, h, m, timeZone).toISOString();

  return [
    {
      id: 'sample-1',
      title: 'Farmers market',
      person: 'family',
      allDay: false,
      start: at(today, 9, 30),
      end: at(today, 11),
      location: 'Union Square',
      notes: 'Bring the tote bags and cash for the honey stall',
    },
    { id: 'sample-2', title: 'Call with parents', person: 'you', allDay: false, start: at(today, 13), end: at(today, 13, 45) },
    {
      id: 'sample-3',
      title: 'Dinner at Lina’s',
      person: 'partner',
      allDay: false,
      start: at(today, 18, 30),
      end: at(today, 21),
      location: 'Lina’s',
    },
    {
      id: 'sample-4',
      title: 'Dentist',
      person: 'you',
      allDay: false,
      start: at(tomorrow, 8),
      end: at(tomorrow, 9),
      location: 'Main St Dental',
      notes: 'Bring the insurance card',
    },
    { id: 'sample-5', title: 'Yoga', person: 'partner', allDay: false, start: at(tomorrow, 19), end: at(tomorrow, 20) },
    { id: 'sample-6', title: 'Recycling pickup', person: 'family', allDay: true, start: tomorrow, end: addDays(tomorrow, 1) },
    {
      id: 'sample-7',
      title: 'Swim class',
      person: 'family',
      allDay: false,
      start: at(addDays(today, 3), 9),
      end: at(addDays(today, 3), 9, 45),
      location: 'Y pool',
    },
    {
      id: 'sample-9',
      title: 'Parent–teacher conference with Ms. Alvarez',
      person: 'kids',
      allDay: false,
      start: at(addDays(today, 2), 15, 30),
      end: at(addDays(today, 2), 16),
      location: 'Room 12',
    },
    { id: 'sample-8', title: 'Weekend trip', person: 'family', allDay: true, start: addDays(today, 4), end: addDays(today, 6) },
    { id: 'meal-1', title: 'Pav bhaji', person: 'family', allDay: true, start: today, end: tomorrow, kind: 'meal' },
    { id: 'meal-2', title: 'Pasta primavera', person: 'family', allDay: true, start: tomorrow, end: addDays(tomorrow, 1), kind: 'meal' },
    { id: 'meal-3', title: 'Varan bhaat', person: 'family', allDay: true, start: addDays(today, 2), end: addDays(today, 3), kind: 'meal' },
  ];
}
