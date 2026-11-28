import { describe, expect, it } from 'vitest';
import { addDays, dateKey, startOfDay, weekday, zonedToInstant } from '../shared/time.js';

const NY = 'America/New_York';
const HOUR = 3_600_000;

describe('dateKey', () => {
  it('uses the household zone, not UTC', () => {
    // 02:30 UTC on Nov 25 is still the evening of Nov 24 in New York.
    expect(dateKey(new Date('2026-11-25T02:30:00Z'), NY)).toBe('2026-11-24');
    expect(dateKey(new Date('2026-11-25T05:30:00Z'), NY)).toBe('2026-11-25');
  });
});

describe('addDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('rejects malformed keys', () => {
    expect(() => addDays('2026-1-1', 1)).toThrow();
  });
});

describe('weekday', () => {
  it('is 0 for Sunday', () => {
    expect(weekday('2026-11-22')).toBe(0);
    expect(weekday('2026-11-28')).toBe(6);
  });
});

describe('zonedToInstant', () => {
  it('converts wall time in winter (EST, UTC-5)', () => {
    expect(zonedToInstant('2026-11-24', 9, 30, NY).toISOString()).toBe('2026-11-24T14:30:00.000Z');
  });

  it('converts wall time in summer (EDT, UTC-4)', () => {
    expect(zonedToInstant('2026-07-04', 9, 30, NY).toISOString()).toBe('2026-07-04T13:30:00.000Z');
  });

  it('handles times right after the spring-forward gap', () => {
    // 2026-03-08: clocks jump 02:00 → 03:00.
    expect(zonedToInstant('2026-03-08', 3, 0, NY).toISOString()).toBe('2026-03-08T07:00:00.000Z');
    expect(zonedToInstant('2026-03-08', 1, 59, NY).toISOString()).toBe('2026-03-08T06:59:00.000Z');
  });

  it('works in a zone east of UTC', () => {
    expect(zonedToInstant('2026-11-24', 0, 0, 'Asia/Kolkata').toISOString()).toBe('2026-11-23T18:30:00.000Z');
  });
});

describe('startOfDay', () => {
  it('gives 23-hour and 25-hour days at the DST changes', () => {
    const len = (key: string) => startOfDay(addDays(key, 1), NY).getTime() - startOfDay(key, NY).getTime();
    expect(len('2026-03-08')).toBe(23 * HOUR);
    expect(len('2026-11-01')).toBe(25 * HOUR);
    expect(len('2026-11-24')).toBe(24 * HOUR);
  });
});
