import { afterEach, describe, expect, it } from 'vitest';
import { formatClock, formatTemp, formatTime, setClockFormat } from '../shared/format.js';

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
