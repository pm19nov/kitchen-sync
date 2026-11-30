/**
 * Event notes (iCalendar DESCRIPTION) cleaned up for a wall display: plain text, no links, no meeting-join
 * boilerplate, no codes, passwords or phone and claim numbers, no holiday-calendar filler; kept short. Anyone in the
 * room can read the screen, so when in doubt a line is left out.
 */

/** Longest note kept; the display shows at most a couple of lines. */
export const NOTES_MAX = 240;

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  bull: '•',
  middot: '·',
  eacute: 'é',
  egrave: 'è',
  aacute: 'á',
  ntilde: 'ñ',
  uuml: 'ü',
  ouml: 'ö',
  auml: 'ä',
  ccedil: 'ç',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED[name.toLowerCase()] ?? whole;
  });
}

/** Where invitation boilerplate begins: nothing after it is worth showing. */
const BOILERPLATE =
  /^(-::~|─{3,}|_{5,}|-{5,}|join (with )?(google meet|zoom|microsoft teams)|join zoom meeting|microsoft teams meeting|invitation from google calendar|you have been invited)/i;
/** Lines that are never shown, whatever follows: log-ins, dial-ins, Wi-Fi details. */
const SECRET_WORDS = /passcode|password|passwd|access code|meeting id|conference id|dial[- ]in|wi-?fi|\bssid\b|lockbox/i;
/** A code with its value: "Gate code: 4821#", "Alarm code 1234", "PIN 0000", "combo 12-34". Not "Pin the poster up". */
const CODE_VALUE = /\b(pin|code|combo|combination|key)\b\W{0,3}[\w#*-]*\d/i;
/** A labelled number: "Phone: 555…", "Claim #360228618", "Order no. A12". Not "Order: pizza". */
const LABELLED_NUMBER =
  /\b(phone|tel|mobile|cell|claim|account|acct|policy|confirmation|order|booking|reference|ref|member|card)\b\s*(#|no\.?|number)?\s*[:#]\s*\S*\d/i;
/** What Google's holiday calendars attach to every holiday. */
const HOLIDAY_NOISE = /^(public holiday|observance|to hide observances\b.*)$/i;
const URL = /\b(?:https?:\/\/|www\.)\S+|<?\b[\w.+-]+@[\w-]+\.[\w.]+>?/gi;

/** Runs of digits with separators that might be a phone, claim or card number. */
const NUMBERISH = /\(?\+?\d[\d\s().-]*\d\)?/g;
/** Dates and times are not secrets: "2026-12-04", "12.04.2026", "10.30-11.30", "9:30". */
const DATE_OR_TIME = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[.-]\d{1,2}[.-]\d{2,4}|\d{1,2}[.:]\d{2}(-\d{1,2}[.:]\d{2})?|\d{1,4})$/;

/** Removes phone-, claim- and card-like numbers (seven digits or more), keeping dates, times and the words around. */
function withoutLongNumbers(line: string): string {
  return line.replace(NUMBERISH, (run) => {
    if ((run.match(/\d/g) ?? []).length < 7) return run;
    const tokens = run
      .trim()
      .split(/\s+/)
      .map((t) => t.replace(/\s*-\s*/g, '-'));
    return tokens.every((t) => DATE_OR_TIME.test(t)) ? run : ' ';
  });
}

export function cleanNotes(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = decodeEntities(
    raw
      .replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/\r\n?/g, '\n'),
  );

  const lines: string[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (BOILERPLATE.test(t)) break;
    // Links go first, so a number inside a link never takes the words around it along.
    const words = t.replace(URL, ' ');
    if (SECRET_WORDS.test(words) || CODE_VALUE.test(words) || LABELLED_NUMBER.test(words) || HOLIDAY_NOISE.test(words.trim())) {
      continue;
    }
    const clean = withoutLongNumbers(words)
      .replace(/\s+/g, ' ')
      .replace(/^[\s:·•\-–—]+|[\s:·•\-–—]+$/g, '')
      .trim();
    if (clean) lines.push(clean);
  }
  const joined = lines.join('\n');
  if (!joined) return null;
  if (joined.length <= NOTES_MAX) return joined;
  const cut = joined.slice(0, NOTES_MAX);
  const space = cut.lastIndexOf(' ');
  return `${(space > NOTES_MAX * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, '')}…`;
}
