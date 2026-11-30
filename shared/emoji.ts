/**
 * A friendly emoji for an event, guessed from its title. First match wins, so specific words come before
 * general ones ("swim class" before "class"). Returns null when nothing fits; the display then shows a dot.
 * Needs a colour-emoji font on the device (Pi: the fonts-noto-color-emoji package).
 */
const RULES: [RegExp, string][] = [
  // Family festivals and holidays (Gudi Padwa before the Diwali rule, which also matches "padwa")
  [/gudi padwa/i, '🚩'],
  [/lakshmi|diwali|deepavali|narak|padwa|bhaubeej|bhai dooj/i, '🪔'],
  [/ganesh|ganpati|gauri/i, '🐘'],
  [/holi\b/i, '🎨'],
  [/sankranti|makar/i, '🪁'],
  [/dasara|dussehra|navratri|ghatasthapana/i, '🌼'],
  [/raksha|rakhi|narali/i, '🪢'],
  [/gokulashtami|janmashtami|krishna/i, '🦚'],
  [/shivaji|maharashtra din/i, '🚩'],
  [/shivratri|ram navami|hanuman|datta|ekadashi/i, '🕉️'],
  [/thanksgiving/i, '🦃'],
  [/christmas/i, '🎄'],
  [/new year/i, '🎆'],
  [/halloween/i, '🎃'],
  [/valentine/i, '❤️'],
  [/independence day|4th of july|fourth of july/i, '🎆'],
  [/easter/i, '🐣'],
  [/black friday|cyber monday/i, '🛍️'],
  [/mother'?s day|father'?s day/i, '💐'],
  [/memorial day|veterans day|labor day|presidents'? day|martin luther|juneteenth|columbus|indigenous/i, '🇺🇸'],
  [/daylight saving/i, '🕰️'],
  [/election/i, '🗳️'],
  // Life
  [/birthday|bday/i, '🎂'],
  [/anniversary/i, '💍'],
  [/wedding/i, '💒'],
  [/baby shower/i, '🍼'],
  [/party|celebrat/i, '🎉'],
  [/swim/i, '🏊'],
  [/yoga/i, '🧘'],
  [/gym|workout|run\b|running|soccer|football|tennis|cricket|basketball/i, '🏃'],
  [/dance|ballet/i, '💃'],
  [/music|piano|guitar|violin/i, '🎵'],
  [/dentist|teeth/i, '🦷'],
  [/repair|technician|plumber|electrician|hvac|warranty|appliance|handyman/i, '🔧'],
  [/doctor|pediatric|checkup|check-up|clinic|hospital|vaccin/i, '🩺'],
  [/daycare|day care|preschool|nursery/i, '🧸'],
  [/school|class|lesson/i, '🎒'],
  [/flight|airport|fly to/i, '✈️'],
  [/trip|vacation|holiday/i, '🧳'],
  [/farmers market|grocer|costco|shopping/i, '🥕'],
  [/dinner|lunch|brunch|breakfast|restaurant/i, '🍽️'],
  [/call|zoom|facetime/i, '📞'],
  [/meeting|standup|interview/i, '💼'],
  [/haircut|salon/i, '💇'],
  [/temple|puja|pooja|mandir/i, '🛕'],
  [/recycl/i, '♻️'],
  [/trash|garbage/i, '🗑️'],
  // Word starts only: "parent" is not rent, "Ms. Paylor" is still pay (rare enough).
  [/\b(pay|payment|payday|bills?|rent|tax|taxes)\b/i, '💳'],
  [/movie|cinema/i, '🎬'],
  [/park|playground|zoo/i, '🌳'],
  [/library|book/i, '📚'],
  [/clean/i, '🧹'],
  // Last: an appointment that nothing above recognised.
  [/appointment/i, '📅'],
];

export function eventEmoji(title: string): string | null {
  for (const [re, emoji] of RULES) if (re.test(title)) return emoji;
  return null;
}

/** Days worth a little celebration on screen: festivals and birthdays. */
export function isCelebration(title: string): boolean {
  return /birthday|anniversary|diwali|lakshmi|padwa|bhaubeej|ganesh|holi\b|gudi padwa|dasara|sankranti|christmas|new year|thanksgiving/i.test(
    title,
  );
}

const POSS = "(?:['’]s|['’])";
const OCCASION = '(birthday|bday|anniversary)';
const SHORTEN: RegExp[] = [
  // "Happy Birthday Aai", "Birthday: Rohan", "Happy anniversary to Aai & Baba"
  new RegExp(`^(?:happy\\s+)?${OCCASION}\\s*(?:[:\\-–—]\\s*|to\\s+|of\\s+)?(.+?)!*$`, 'i'),
  // "Maya’s birthday", "Aai & Baba's Anniversary", "Rohan birthday"
  new RegExp(`^(.+?)${POSS}?\\s+${OCCASION}!*$`, 'i'),
];

/**
 * Whether what's left looks like a name ("Maya", "Ms. Madhavi", "Aai & Baba"): a few capitalised words. Not "Happy",
 * and not a phrase like "party for Rohan" or "Rohan school pickup", which keep the whole title.
 */
function isName(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 4 || /^happy$/i.test(text)) return false;
  return words.every((w) => /^(?:\p{Lu}|&|and$)/u.test(w)) && words.some((w) => /\p{L}/u.test(w));
}

/**
 * A shorter title for small spaces (the month grid), where the emoji already says what kind of day it is:
 * "Maya’s birthday" → "Maya", "Happy Birthday Aai" → "Aai", "Happy Diwali" → "Diwali". Anything else, or a
 * title with nothing left after shortening, is returned unchanged. "Weekly" goes too: the grid already shows the
 * class every week ("Weekly Music Classes" → "Music Classes").
 */
export function shortTitle(title: string): string {
  const t = title.trim().replace(/^(?:weekly|daily)\s+(\S)/i, (_, first: string) => first.toUpperCase());
  if (!eventEmoji(t)) return t;
  for (const re of SHORTEN) {
    const m = re.exec(t);
    if (!m) continue;
    const name = (re === SHORTEN[0] ? m[2] : m[1])?.trim() ?? '';
    if (isName(name)) return name;
  }
  return t.replace(/^happy\s+(\S)/i, (_, first: string) => first.toUpperCase());
}
