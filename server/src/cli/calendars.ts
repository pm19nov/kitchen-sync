/**
 * Checks every configured calendar and shows how the display will treat it:
 * iCloud calendars per account (shown as whom, or hidden) and each calendar link
 * (how many events it has in the coming week, or why it failed).
 * Use it to set CALENDARS_HIDE / CALENDARS_FAMILY and to test a new CALENDAR_FEED_*.
 *
 *   npm run calendars
 */
import { CalDavClient } from '../calendar/caldav.js';
import { fetchFeedEvents } from '../calendar/feeds.js';
import { listHouseholdCalendars } from '../calendar/household.js';
import { loadConfig } from '../config.js';
import { loadEnv } from '../env.js';

loadEnv();

const config = loadConfig();
const { accounts, serverUrl, hidden, family, kids, meals, feeds } = config.calendar;
const names = config.names;
let failed = false;

if (accounts.length === 0 && feeds.length === 0) {
  console.log('No calendars in .env yet: add ICLOUD_YOU_USER / ICLOUD_YOU_APP_PASSWORD, or a CALENDAR_FEED_* link.');
  process.exit(1);
}

if (accounts.length > 0) {
  try {
    const rows = await listHouseholdCalendars(
      accounts.map((a) => ({ person: a.person, client: new CalDavClient(a.username, a.password, serverUrl) })),
      { hidden, family, kids, meals },
    );
    for (const who of ['you', 'partner'] as const) {
      const mine = rows.filter((r) => r.account === who);
      if (mine.length === 0) continue;
      console.log(`\niCloud: ${names[who]}'s account`);
      for (const r of mine) {
        const how = r.shownAs === 'hidden' ? 'hidden' : r.shownAs === 'meals' ? 'meal plan' : `shown as ${names[r.shownAs]}`;
        console.log(`  ${r.name.padEnd(32)} ${how}`);
      }
    }
    console.log('  (change with CALENDARS_HIDE, CALENDARS_FAMILY, CALENDARS_KIDS and CALENDARS_MEALS in .env)');
  } catch (err) {
    failed = true;
    console.error(`\niCloud: ${err instanceof Error ? err.message : err}`);
  }
}

if (feeds.length > 0) {
  console.log('\nCalendar links');
  for (const feed of feeds) {
    try {
      const events = await fetchFeedEvents(feed, new Date(), config.timezone);
      const how = feed.kind === 'meal' ? 'meal plan' : `shown as ${names[feed.person]}`;
      console.log(`  ${feed.name.padEnd(32)} ok, ${events.length} event(s) this month and next week, ${how}`);
    } catch (err) {
      failed = true;
      console.log(`  ${feed.name.padEnd(32)} FAILED: ${err instanceof Error ? err.message : err}`);
    }
  }
}

process.exit(failed ? 1 : 0);
