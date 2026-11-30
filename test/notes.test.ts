import { describe, expect, it } from 'vitest';
import { cleanNotes, NOTES_MAX } from '../server/src/calendar/notes.js';

describe('cleanNotes', () => {
  it('keeps plain notes, trimmed, line by line', () => {
    expect(cleanNotes('  Bring the insurance card \n\n Arrive 10 min early ')).toBe('Bring the insurance card\nArrive 10 min early');
  });

  it('is empty for nothing worth showing', () => {
    expect(cleanNotes(undefined)).toBeNull();
    expect(cleanNotes('')).toBeNull();
    expect(cleanNotes('https://example.com/rsvp')).toBeNull();
  });

  it('turns HTML into text (Google Calendar descriptions)', () => {
    expect(cleanNotes('<b>Bring</b> snacks &amp; water<br>Gate&nbsp;B')).toBe('Bring snacks & water\nGate B');
  });

  it('decodes numeric and common named entities (Outlook, Google)', () => {
    expect(cleanNotes('Maya&#8217;s notes &mdash; it&#x27;s fine&hellip;')).toBe("Maya’s notes — it's fine…");
    expect(cleanNotes('Caf&eacute; &unknown; stays')).toBe('Café &unknown; stays');
  });

  it('removes links and email addresses, keeping the words around them', () => {
    expect(cleanNotes('Menu: https://lina.example/menu — ask mom@example.com')).toBe('Menu: — ask');
    // A number inside a link never takes its line along.
    expect(cleanNotes('Bring cash\nDetails: https://zoom.us/j/98765432101 then lunch')).toBe('Bring cash\nDetails: then lunch');
  });

  it('stops at meeting-join boilerplate and drops passcode lines', () => {
    const google = 'Agenda: report cards\n-::~:~::~:~:~:~:~:~::~:~::-\nJoin with Google Meet: https://meet.google.com/abc\nPIN: 1234';
    expect(cleanNotes(google)).toBe('Agenda: report cards');
    expect(cleanNotes('Room 12\nPasscode: 998877\nMeeting ID: 123 456')).toBe('Room 12');
    expect(cleanNotes('Join Zoom Meeting\nhttps://zoom.us/j/1')).toBeNull();
  });

  it('drops labelled phone, claim and account numbers, and removes bare long numbers', () => {
    const warranty = 'Technician: GoAT\nPhone: 555 123 4567\nClaim: 360228618\nService window: 3:00 PM - 8:00 PM';
    expect(cleanNotes(warranty)).toBe('Technician: GoAT\nService window: 3:00 PM - 8:00 PM');
    expect(cleanNotes('Order #: A1B2\nBring ID')).toBe('Bring ID');
    expect(cleanNotes('Call (555) 123-4567 first')).toBe('Call first');
  });

  it('drops door, gate and alarm codes, PINs and Wi-Fi details', () => {
    expect(cleanNotes('Gate code: 4821#\nBring snacks')).toBe('Bring snacks');
    expect(cleanNotes('Alarm code 1234')).toBeNull();
    expect(cleanNotes('PIN 0000')).toBeNull();
    expect(cleanNotes('Wifi: Home5G / hunter22')).toBeNull();
    expect(cleanNotes('Lockbox on the back door')).toBeNull();
  });

  it('keeps ordinary words that only look like secrets', () => {
    expect(cleanNotes('Pin the poster up\nBring tape')).toBe('Pin the poster up\nBring tape');
    expect(cleanNotes('Order: pizza and salad')).toBe('Order: pizza and salad');
    expect(cleanNotes('Dress code: casual')).toBe('Dress code: casual');
  });

  it('keeps dates, times and short numbers', () => {
    expect(cleanNotes('Toddlers 9:10 - 9:30am\nRoom 12, $85 fee')).toBe('Toddlers 9:10 - 9:30am\nRoom 12, $85 fee');
    expect(cleanNotes('Field trip forms due 2026-12-04')).toBe('Field trip forms due 2026-12-04');
    expect(cleanNotes('Rehearsal 10.30-11.30 in hall')).toBe('Rehearsal 10.30-11.30 in hall');
    expect(cleanNotes('Meet 2026-12-04 10.30-11.30')).toBe('Meet 2026-12-04 10.30-11.30');
  });

  it('drops the filler Google holiday calendars attach', () => {
    expect(cleanNotes('Public holiday')).toBeNull();
    expect(cleanNotes('Observance\nTo hide observances, go to Google Calendar Settings > Holidays in United States')).toBeNull();
  });

  it('cuts long notes at a word, with an ellipsis', () => {
    const long = 'word '.repeat(100);
    const out = cleanNotes(long)!;
    expect(out.length).toBeLessThanOrEqual(NOTES_MAX + 1);
    expect(out.endsWith('word…')).toBe(true);
  });
});
