/**
 * Ready-made calendar links. Enable one with:  CALENDAR_FEED_MARATHI_FESTIVALS="preset:marathi-festivals"
 *
 * marathi-festivals: Google's public "Holidays in India" calendar (dates kept up to date by Google
 * for future years), reduced to the festivals a Maharashtrian family celebrates and shown with their
 * Marathi names. Dates are India's; a tithi-based festival can fall a day earlier in the US.
 */
export interface Preset {
  url: string;
  /** Source title (case-insensitive) → title shown. Anything not listed is left out. */
  only: Record<string, string>;
  /** Fixed-date events added every year (not in the source calendar). */
  yearly: { month: number; day: number; title: string }[];
}

const GOOGLE_INDIA = 'https://calendar.google.com/calendar/ical/en.indian%23holiday%40group.v.calendar.google.com/public/basic.ics';

export const PRESETS: Record<string, Preset> = {
  'marathi-festivals': {
    url: GOOGLE_INDIA,
    only: {
      'makar sankranti': 'Makar Sankranti',
      'shivaji jayanti': 'Shivaji Jayanti',
      'maha shivaratri': 'Mahashivratri',
      holi: 'Holi',
      'gudi padwa': 'Gudi Padwa',
      'rama navami': 'Ram Navami',
      'raksha bandhan': 'Narali Purnima · Raksha Bandhan',
      janmashtami: 'Gokulashtami',
      'janmashtami (smarta)': 'Gokulashtami',
      'ganesh chaturthi': 'Ganesh Chaturthi',
      'first day of sharad navratri': 'Ghatasthapana',
      dussehra: 'Dasara',
      'naraka chaturdasi': 'Narak Chaturdashi',
      'diwali/deepavali': 'Lakshmi Pujan',
      'govardhan puja': 'Diwali Padwa',
      'bhai duj': 'Bhaubeej',
    },
    yearly: [{ month: 5, day: 1, title: 'Maharashtra Din' }],
  },
};
