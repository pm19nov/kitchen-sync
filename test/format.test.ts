import { afterEach, describe, expect, it } from 'vitest';
import { formatClock, formatTemp, formatTime, formatTimeRange, setClockFormat } from '../shared/format.js';

const NY = 'America/New_York';

describe('formatClock / formatTime', () => {
  it('uses a 12-hour clock with no leading zero', () => {
    expect(formatClock(new Date('2026-11-22T12:42:00Z'), NY)).toEqual({ time: '7:42', period: 'AM' });
    expect(formatTime(new Date('2026-11-22T23:05:00Z'), NY)).toBe('6:05 PM');
  });

  it('shows noon and midnight as 12', () => {
    expect(formatTime(new Date('2026-11-22T17:00:00Z'), NY)).toBe('12:00 PM');
    expect(formatTime(new Date('2026-11-23T05:00:00Z'), NY)).toBe('12:00 AM');
  });

  it('uses a plain space, never ICU narrow no-break space', () => {
    expect(formatTime(new Date('2026-11-22T14:30:00Z'), NY)).not.toMatch(/[  ]/);
  });
});

describe('24-hour clock', () => {
  afterEach(() => setClockFormat('12h'));

  it('shows two-digit hours and no AM/PM', () => {
    setClockFormat('24h');
    expect(formatClock(new Date('2026-11-22T23:05:00Z'), NY)).toEqual({ time: '18:05', period: '' });
    expect(formatTime(new Date('2026-11-23T05:00:00Z'), NY)).toBe('00:00');
    expect(formatTime(new Date('2026-11-22T12:42:00Z'), NY)).toBe('07:42');
  });
});

describe('formatTemp', () => {
  it('rounds', () => {
    expect(formatTemp(47.6)).toBe('48°');
    expect(formatTemp(-0.4)).toBe('0°');
  });
});

describe('formatTimeRange', () => {
  afterEach(() => setClockFormat('12h'));
  const at = (iso: string) => new Date(iso);

  it('says the period once when both ends share it, and drops ":00"', () => {
    expect(formatTimeRange(at('2026-11-30T14:30:00Z'), at('2026-11-30T16:00:00Z'), NY)).toBe('9:30–11 AM');
    expect(formatTimeRange(at('2026-11-30T13:00:00Z'), at('2026-11-30T14:00:00Z'), NY)).toBe('8–9 AM');
  });

  it('gives both periods across noon', () => {
    expect(formatTimeRange(at('2026-11-30T16:30:00Z'), at('2026-11-30T18:00:00Z'), NY)).toBe('11:30 AM–1 PM');
  });

  it('uses plain 24-hour times', () => {
    setClockFormat('24h');
    expect(formatTimeRange(at('2026-11-30T14:30:00Z'), at('2026-11-30T16:00:00Z'), NY)).toBe('09:30–11:00');
  });
});
