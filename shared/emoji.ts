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
  [/doctor|pediatric|checkup|check-up|clinic|vaccin|appointment/i, '🩺'],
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
  [/pay|bill|rent|tax/i, '💳'],
  [/movie|cinema/i, '🎬'],
  [/park|playground|zoo/i, '🌳'],
  [/library|book/i, '📚'],
  [/clean/i, '🧹'],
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
