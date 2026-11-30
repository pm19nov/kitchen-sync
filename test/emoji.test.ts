import { describe, expect, it } from 'vitest';
import { eventEmoji, isCelebration, shortTitle } from '../shared/emoji.js';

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
    expect(eventEmoji('Choice Home Warranty microwave appointment')).toBe('🔧');
    expect(eventEmoji("Book Kith's Children's Hospital appointment")).toBe('🩺');
    expect(eventEmoji('Haircut appointment')).toBe('💇');
    expect(eventEmoji('Passport appointment')).toBe('📅');
  });
  it('returns null when nothing fits', () => {
    expect(eventEmoji('Misc')).toBeNull();
    // "rent" inside "parent" is not a bill.
    expect(eventEmoji('Parent–teacher conference')).toBeNull();
    expect(eventEmoji('Pay rent')).toBe('💳');
    expect(eventEmoji('Property taxes due')).toBe('💳');
    // Whole words only: these are not bills.
    expect(eventEmoji('Taxi to Dad')).toBeNull();
    expect(eventEmoji('Rental pickup')).toBeNull();
    expect(eventEmoji('Billy visits')).toBeNull();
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

describe('shortTitle', () => {
  it('leaves just the name on birthdays and anniversaries', () => {
    expect(shortTitle('Maya’s birthday')).toBe('Maya');
    expect(shortTitle('Happy Birthday Aai')).toBe('Aai');
    expect(shortTitle('Birthday: Rohan')).toBe('Rohan');
    expect(shortTitle("Aai & Baba's Anniversary")).toBe('Aai & Baba');
    expect(shortTitle('Happy anniversary to Aai & Baba')).toBe('Aai & Baba');
  });

  it('drops "Happy" when the emoji already says it', () => {
    expect(shortTitle('Happy Diwali')).toBe('Diwali');
    expect(shortTitle('Happy Birthday!')).toBe('Birthday!');
    expect(shortTitle('Happy birthday')).toBe('Birthday');
  });

  it('drops "Weekly" from a repeating class: the grid shows it every week', () => {
    expect(shortTitle('Weekly Music Classes')).toBe('Music Classes');
    expect(shortTitle('Weekly Primary Spanish Lesson')).toBe('Primary Spanish Lesson');
    expect(shortTitle('Daily standup')).toBe('Standup');
    expect(shortTitle('Weekly')).toBe('Weekly');
  });

  it('leaves everything else alone', () => {
    expect(shortTitle('Birthday party for Rohan')).toBe('Birthday party for Rohan');
    // What's left must look like a name, else the occasion would be lost.
    expect(shortTitle('Birthday - Rohan school pickup')).toBe('Birthday - Rohan school pickup');
    expect(shortTitle('Ms. Madhavi’s birthday')).toBe('Ms. Madhavi');
    expect(shortTitle('Happy hour')).toBe('Happy hour');
    expect(shortTitle('Dentist')).toBe('Dentist');
  });
});
