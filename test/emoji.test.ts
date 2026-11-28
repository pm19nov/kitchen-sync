import { describe, expect, it } from 'vitest';
import { eventEmoji, isCelebration } from '../shared/emoji.js';

describe('eventEmoji', () => {
  it('picks an emoji from the title, specific words first', () => {
    expect(eventEmoji('Swim class')).toBe('🏊');
    expect(eventEmoji('Piano class')).toBe('🎵');
    expect(eventEmoji('Math class')).toBe('🎒');
    expect(eventEmoji('Lakshmi Pujan')).toBe('🪔');
    expect(eventEmoji('Ganesh Chaturthi')).toBe('🐘');
    expect(eventEmoji('Thanksgiving Day')).toBe('🦃');
    expect(eventEmoji("Aai's Birthday")).toBe('🎂');
    expect(eventEmoji('Dentist')).toBe('🦷');
    expect(eventEmoji('Daycare closed')).toBe('🧸');
    expect(eventEmoji('Gudi Padwa')).toBe('🚩');
    expect(eventEmoji('Diwali Padwa')).toBe('🪔');
  });
  it('returns null when nothing fits', () => {
    expect(eventEmoji('Misc')).toBeNull();
  });
  it('does not match "holi" inside other words', () => {
    expect(eventEmoji('Holi')).toBe('🎨');
    expect(eventEmoji('Holiday party')).toBe('🎉');
  });
});

describe('isCelebration', () => {
  it('marks festivals and birthdays', () => {
    expect(isCelebration('Lakshmi Pujan')).toBe(true);
    expect(isCelebration("Aai's Birthday")).toBe(true);
    expect(isCelebration('Dentist')).toBe(false);
  });
});
