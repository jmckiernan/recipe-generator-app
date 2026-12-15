// Read free-form food notes ("Two 2.5 lb bags of Mexican cheese blend expiring
// on 5/9/27", "Peas opened.", "Costco walnuts, half bag") into structured items.
// Used for importing lists and for the quick-add box.

import type { Location, QtyLevel } from './types';
import { frozenFirst, holdAndFoods, KEPT_ONLY, nameAndFoods, normalizeName, otherAlphabetName } from './normalize';
import { HALF_GALLON } from './quickAdd';
import { spanishName } from './spanishFood';
import { getLanguage, t as tr } from '../i18n';
import { addDays, toISODate } from './shelfLife';
import { classify, GROUPS, groupDays, THAWED, usualPlace, type GroupId } from './taxonomy';
import {
  AMOUNT,
  amountValue,
  capName,
  COUNT_AFTER,
  countPhrase,
  looksLikeFraction,
  MEASURE,
  numberWord,
  numberWords,
  plainTyped,
  RANGE,
  sizeLabel,
  ZERO_IN_NAME,
} from './typedAmount';

export type DateKind = 'best-by' | 'use-by' | 'sell-by' | 'packed' | 'estimated';

export interface NoteItem {
  raw: string;
  /** Lowercase, matchable name ("cream cheese"). */
  name: string;
  brand?: string;
  count: number;
  qtyLevel: QtyLevel;
  /** Package size as written, normalized ("8 oz", "1 lb 11 oz", "4-pack"). */
  size?: string;
  /** true opened, false sealed, undefined not said. */
  opened?: boolean;
  location: Location;
  group: GroupId;
  /** The date as written on the package, if any (YYYY-MM-DD). */
  printedDate?: string;
  dateKind: DateKind;
  /** Final date the app uses. */
  expiresAt: string;
  expiryEstimated: boolean;
  notes?: string;
  useSoon?: boolean;
  /** Things the person should check in the review step. */
  issues: string[];
}

// ---------- Small helpers ----------

/** A count: digits, or a number word up to twenty ("twelve", "doce"). */
const numPattern = () => `(\\d+(?:\\.\\d+)?|${numberWords()})`;
function num(s: string): number {
  const n = Number(s);
  return Number.isFinite(n) ? n : numberWord(s) ?? 1;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  // Spanish: enero, febrero, marzo, abril, mayo, junio, julio, agosto, septiembre/setiembre, octubre, noviembre, diciembre
  ene: 1, abr: 4, ago: 8, set: 9, dic: 12,
};
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?' +
  '|ene(?:ro)?|febrero|marzo|abr(?:il)?|mayo|junio|julio|ago(?:sto)?|sept?(?:iembre)?|set(?:iembre)?|octubre|noviembre|dic(?:iembre)?)';
const monthNum = (m: string) => MONTHS[m.slice(0, m.toLowerCase().startsWith('sept') ? 4 : 3).toLowerCase()] ?? MONTHS[m.slice(0, 3).toLowerCase()];
/** Numeric dates: month first in English (12/20), day first in Spanish (20/12). */
const dayFirst = () => getLanguage() === 'es';

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();

/** Voice-dictation and spelling slips seen in real notes. */
const FIXES: [RegExp, string][] = [
  [/\bbest\s+buy\b/gi, 'best by'],
  [/\bicelandic\s+sky\b/gi, 'icelandic skyr'],
  [/\bsky\s+yogurt\b/gi, 'skyr yogurt'],
  [/\b(irish\s+)?ker+y?\s*gold\b/gi, 'Kerrygold'],
  [/\bpoyo\b/gi, 'pollo'],
  [/\btrek\s+mix\b/gi, 'trail mix'],
  [/\bbaby\s*bell\b/gi, 'babybel'],
  [/\bcostco's\b/gi, 'costco'],
];

const BRANDS: [RegExp, string][] = [
  [/\btrader\s+joe'?s\b/i, "Trader Joe's"],
  [/\bcostco\b/i, 'Costco'],
  [/\bkirkland\b/i, 'Kirkland'],
  [/\bwhole\s+foods\b/i, 'Whole Foods'],
  [/\bphiladelphia\b/i, 'Philadelphia'],
  [/\bdaisy\b/i, 'Daisy'],
  [/\bdietz\s*(?:and|&)\s*watson\b/i, 'Dietz & Watson'],
  [/\bkerrygold\b/i, 'Kerrygold'],
  [/\bsuja\b/i, 'Suja'],
  [/\bbob'?s\s+red\s+mill\b/i, "Bob's Red Mill"],
  [/\bghirardelli\b/i, 'Ghirardelli'],
  [/\bsafe\s+catch\b/i, 'Safe Catch'],
  [/\bmartinelli'?s\b/i, "Martinelli's"],
  [/\bfage\b/i, 'Fage'],
  [/\bchobani\b/i, 'Chobani'],
  [/\btillamook\b/i, 'Tillamook'],
  [/\bkraft\b/i, 'Kraft'],
  [/\bheinz\b/i, 'Heinz'],
  [/\bbarilla\b/i, 'Barilla'],
  [/\bstarbucks\b/i, 'Starbucks'],
  [/\b(?<!-)a2\b/i, 'a2'],
];
/** Brands that are shops: said on their own, they tell where a food came from, never which food. */
const STORES = new Set(['Costco', "Trader Joe's", 'Whole Foods', 'Kirkland']);

/** Words that describe packaging or marketing, not the food. */
const FILLER =
  /\b(organic|all[- ]natural|natural|single|singles|individual|individually wrapped|packs?|packets?|bags?|boxes|box|bottles?|jars?|containers?|tubs?|blocks?|pouches|pouch|cartons?|cans?|loaf|loaves|to go|both|each|about|approximately|approx|bunch(?:es)?|of|the)\b/gi;

const UNIT = `(${MEASURE})`;
const cleanSize = sizeLabel;

/** "3/4 bottle", "1/2 left", "1/3 gone": how much is left. Not a size ("1/2 lb", "1 1/2 cups"). */
const FRACTION_LEFT = new RegExp(
  String.raw`(?<!\d\s)\b(\d)\/(\d)(?!\d)(?!\s*-?\s*(?:${MEASURE})\b)\s*(?:of\s+(?:a\s+|the\s+)?)?(?:bottle|bag|jar|box|container|block|tub|carton)?\s*(full|left|gone|remaining)?`,
  'i',
);

// ---------- Dates ----------

interface DateHit {
  date?: string;
  kind?: DateKind | 'expired';
  issue?: string;
  start: number;
  end: number;
}

const KIND_RULES: [RegExp, DateKind | 'expired'][] = [
  [/\bexpired\b|\b(vencid[oa]s?|caducad[oa]s?)(?=\s|$|[,.])/i, 'expired'],
  // Spanish: "consumir (preferentemente) antes de", "vence", "caduca", "fecha de caducidad", "envasado".
  [/\bconsumir\s+(?:preferentemente\s+)?antes\s+(?:del?)?/i, 'best-by'],
  [/\b(?:vencen?|vencimiento|caducan?|caducidad|fecha\s+de\s+caducidad|cad\.)(?:\s+(?:el|en|del?))?(?=\s|$|[,.:])/i, 'use-by'],
  [/\benvasad[oa](?:\s+el)?\b/i, 'packed'],
  [/\bbest\s*(?:by|before|if\s+used\s+by)\b|\bbb\b/i, 'best-by'],
  [/\bsell\s*by\b/i, 'sell-by'],
  [/\bpacked(?:\s+on)?\b/i, 'packed'],
  [/\b(?:use[ds]?(?:\s+or\s+freeze)?\s+by|use-by|expir(?:es|ing|ation)(?:\s+(?:on|date))?|exp\.?|good\s+(?:until|till|thru|through))\b/i, 'use-by'],
];

/**
 * The year a date written without one means. Expired: the latest one not after tomorrow.
 * Otherwise the one that puts it between 45 days ago and about ten months ahead, in any
 * year: "Dec 30" typed on Jan 2 was three days ago, not next December, and "Jan 5" on
 * Dec 20 is next month.
 */
function inferYear(m: number, d: number, today: Date, expired: boolean): number {
  const y = today.getFullYear();
  const daysAway = (year: number) => (new Date(year, m - 1, d).getTime() - today.getTime()) / 86_400_000;
  if (expired) return daysAway(y) > 1 ? y - 1 : y;
  return [y - 1, y, y + 1].find((year) => daysAway(year) >= -45 && daysAway(year) < 320) ?? (daysAway(y) < -45 ? y + 1 : y);
}

function makeDate(y: number | undefined, m: number, d: number | undefined, today: Date, expired: boolean): string | undefined {
  if (!(m >= 1 && m <= 12)) return undefined;
  const year = y === undefined ? undefined : y < 100 ? 2000 + y : y;
  if (d === undefined) {
    if (year === undefined) return undefined;
    return `${year}-${pad(m)}-${pad(lastDay(year, m))}`; // "May 2027" = end of May
  }
  const yy = year ?? inferYear(m, d, today, expired);
  if (!(d >= 1 && d <= lastDay(yy, m))) return undefined;
  return `${yy}-${pad(m)}-${pad(d)}`;
}

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6,
};
const RELATIVE_DAY = new RegExp(
  String.raw`^[\s,.:]*(?:(today|tonight|hoy|esta\s+noche)|(tomorrow|tmrw|ma[ñn]ana)|(day\s+after\s+tomorrow|pasado\s+ma[ñn]ana)` +
    String.raw`|(?:in\s+|en\s+)?(\d{1,3}|a|one|two|three|four|five|six|seven|eight|nine|ten|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s+(days?|d[ií]as?|weeks?|semanas?)` +
    String.raw`|(next\s+week|(?:la\s+)?pr[oó]xima\s+semana|la\s+semana\s+que\s+viene)` +
    String.raw`|(?:this\s+|next\s+|el\s+|este\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|domingo|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado))\b`,
  'i',
);
const SMALL_NUMBER: Record<string, number> = {
  a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
};

/** "tomorrow", "in 3 days", "Friday" (the next one, or today) as a date from `today`. */
function relativeDay(m: RegExpExecArray, today: Date): string | undefined {
  const from = toISODate(today);
  if (m[1]) return from;
  if (m[2]) return addDays(from, 1);
  if (m[3]) return addDays(from, 2);
  if (m[4]) {
    const n = /\d/.test(m[4]) ? Number(m[4]) : SMALL_NUMBER[m[4].toLowerCase()];
    const days = /^(w|s)/i.test(m[5]) ? n * 7 : n;
    return days >= 0 && days <= 400 ? addDays(from, days) : undefined;
  }
  if (m[6]) return addDays(from, 7);
  const day = WEEKDAYS[m[7].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')];
  return addDays(from, (day - today.getDay() + 7) % 7);
}

/** Find a date (and what kind of date) in the text. */
export function findDate(text: string, today: Date): DateHit | undefined {
  let kind: DateKind | 'expired' | undefined;
  let kwStart = -1;
  let kwEnd = -1;
  for (const [re, k] of KIND_RULES) {
    const m = re.exec(text);
    if (m && (kwStart === -1 || m.index < kwStart)) {
      kind = k;
      kwStart = m.index;
      kwEnd = m.index + m[0].length;
    }
  }
  const expired = kind === 'expired';
  // Search after the keyword when there is one, else the whole line (only unambiguous forms).
  const from = kwEnd >= 0 ? kwEnd : 0;
  const tail = text.slice(from);
  const sep = '[\\s,.:/-]*';
  const patterns: { re: RegExp; build: (m: RegExpExecArray) => string | undefined; needsKeyword?: boolean; maybeAmount?: boolean }[] = [
    // January 4th 2027 · Jan 28th/2027 · February 15th. 2027 · July 9, 2027 · December 20th
    {
      re: new RegExp(`^${sep}${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:${sep}(\\d{4}))?`, 'i'),
      build: (m) => makeDate(m[3] ? Number(m[3]) : undefined, monthNum(m[1]), Number(m[2]), today, expired),
    },
    // 20 December 2026
    {
      re: new RegExp(`^${sep}(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:de\\s+)?${MONTH}\\b(?:${sep}(?:de\\s+)?(\\d{4}))?`, 'i'),
      build: (m) => makeDate(m[3] ? Number(m[3]) : undefined, monthNum(m[2]), Number(m[1]), today, expired),
    },
    // May 2027 · June, 2027
    {
      re: new RegExp(`^${sep}${MONTH}\\.?,?\\s+(?:de\\s+)?(\\d{4})\\b`, 'i'),
      build: (m) => makeDate(Number(m[2]), monthNum(m[1]), undefined, today, expired),
    },
    // 12/20/26 · 5-9-2027 · 12/20
    {
      re: /^[\s,.:]*(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/,
      build: (m) =>
        dayFirst()
          ? makeDate(m[3] ? Number(m[3]) : undefined, Number(m[2]), Number(m[1]), today, expired)
          : makeDate(m[3] ? Number(m[3]) : undefined, Number(m[1]), Number(m[2]), today, expired),
      maybeAmount: true,
    },
    // today · tomorrow · in 3 days · next week · Friday · mañana — only right after a keyword
    {
      re: RELATIVE_DAY,
      build: (m) => relativeDay(m, today),
      needsKeyword: true,
    },
    // 12 14 2026 (dictated, spaces) — only right after a keyword
    {
      re: /^[\s,.:]*(\d{1,2})\s+(\d{1,2})\s+(\d{4})\b/,
      build: (m) => (dayFirst() ? makeDate(Number(m[3]), Number(m[2]), Number(m[1]), today, expired) : makeDate(Number(m[3]), Number(m[1]), Number(m[2]), today, expired)),
      needsKeyword: true,
    },
  ];
  for (const p of patterns) {
    if (p.needsKeyword && kwEnd < 0) continue;
    const m = p.re.exec(tail);
    if (!m) continue;
    // With no date word before it, "1/2 onion" or "3/4 bottle ketchup" is how much, not a date.
    if (p.maybeAmount && kwEnd < 0 && !m[3] && looksLikeFraction(Number(m[1]), Number(m[2]))) continue;
    const date = p.build(m);
    if (!date) return { kind, issue: tr('food.notes.badDate', { date: m[0].trim() }), start: kwStart >= 0 ? kwStart : from + m.index, end: from + m.index + m[0].length };
    return { date, kind: kind ?? 'best-by', start: kwStart >= 0 ? kwStart : from + m.index, end: from + m.index + m[0].length };
  }
  if (kwEnd < 0) {
    // No keyword: look anywhere for an unambiguous written-out date ("…, May 2027").
    const any = new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:[\\s,./]*(\\d{4}))?|\\b(\\d{1,2})/(\\d{1,2})/(\\d{2,4})\\b`, 'i').exec(text);
    // Spanish "4 de enero de 2027" / "4 ene 2027".
    const dm = any ? null : new RegExp(`\\b(\\d{1,2})\\s+(?:de\\s+)?${MONTH}\\b(?:[\\s,./]*(?:de\\s+)?(\\d{4}))?`, 'i').exec(text);
    if (dm) {
      const date = makeDate(dm[3] ? Number(dm[3]) : undefined, monthNum(dm[2]), Number(dm[1]), today, false);
      if (date) return { date, kind: 'best-by', start: dm.index, end: dm.index + dm[0].length };
    }
    if (any) {
      const date = any[1]
        ? makeDate(any[3] ? Number(any[3]) : undefined, monthNum(any[1]), Number(any[2]), today, false)
        : dayFirst()
          ? makeDate(Number(any[6]), Number(any[5]), Number(any[4]), today, false)
          : makeDate(Number(any[6]), Number(any[4]), Number(any[5]), today, false);
      if (date) return { date, kind: 'best-by', start: any.index, end: any.index + any[0].length };
    }
    return undefined;
  }
  // A keyword with something odd after it ("expires 15 2027").
  const odd = /^[\s,.:]*([\d\s/.-]{1,12}\d)/.exec(tail);
  if (odd) {
    return { kind, issue: tr('food.notes.unclearDate', { date: odd[1].trim() }), start: kwStart, end: kwEnd + odd[0].length };
  }
  if (kind === 'expired') return { kind, start: kwStart, end: kwEnd };
  return undefined;
}

/**
 * Written-out dates anywhere in `text`, as [start, end) spans: the forms findDate reads
 * that can hold a comma ("January 4, 2027", "4 de enero, 2027", "June, 2027"), with or
 * without a year ("Jan 4th"). A comma inside one is part of the date, not a break
 * between two foods.
 */
export function writtenDates(text: string): { start: number; end: number }[] {
  const year = '(?:[\\s,.:/-]*(?:de\\s+)?\\d{4}\\b)?';
  const re = new RegExp(
    `\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b${year}` + // January 4, 2027
      `|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:de\\s+)?${MONTH}\\b${year}` + // 4 de enero de 2027
      `|\\b${MONTH}\\.?,?\\s+(?:de\\s+)?\\d{4}\\b`, // June, 2027
    'gi',
  );
  return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

// ---------- Expiry ----------

export function computeExpiry(args: {
  group: GroupId;
  location: Location;
  opened?: boolean;
  printedDate?: string;
  kind: DateKind;
  today: Date;
}): { expiresAt: string; estimated: boolean } {
  const g = GROUPS[args.group];
  const today = toISODate(args.today);
  const opened = args.opened ?? g.openByNature ?? false;
  let expiresAt: string;
  let estimated: boolean;
  if (args.printedDate && args.kind === 'packed') {
    expiresAt = addDays(args.printedDate, groupDays(g, args.location));
    estimated = true;
  } else if (args.printedDate && args.kind === 'sell-by') {
    expiresAt = addDays(args.printedDate, g.days[0] <= 14 ? 3 : 14);
    estimated = true;
  } else if (args.printedDate) {
    expiresAt = args.printedDate;
    estimated = false;
  } else {
    expiresAt = addDays(today, groupDays(g, args.location));
    estimated = true;
  }
  // Once opened, many foods go off well before the printed date. Opening date
  // unknown, so assume about now.
  if (opened && g.openedDays && args.location !== 'freezer' && !g.openByNature) {
    const cap = addDays(today, g.openedDays);
    if (cap < expiresAt) {
      expiresAt = cap;
      estimated = true;
    }
  }
  return { expiresAt, estimated };
}

// ---------- One line ----------

const LOCATION_HEADER =
  /^[\s—–\-_=*#:.]*(refrigerator|fridge|freezer|pantry|cupboard|cabinet|spices?|spice rack|refri|refrigerador|nevera|heladera|congelador|despensa|alacena|especias)[\s—–\-_=*#:.]*$/i;
const SPANISH_PLACE: Record<string, Location> = {
  refri: 'fridge',
  refrigerador: 'fridge',
  nevera: 'fridge',
  heladera: 'fridge',
  congelador: 'freezer',
  despensa: 'pantry',
  alacena: 'pantry',
  especias: 'pantry',
};

/**
 * The new date when an item gets opened today, or undefined if opening doesn't
 * shorten it (frozen, fresh produce, already sooner, or no after-opening time).
 */
export function openedExpiry(
  item: { group?: string; name: string; location: Location; expiresAt: string },
  today: Date = new Date(),
): string | undefined {
  if (item.location === 'freezer') return undefined;
  const g = item.group && item.group in GROUPS ? GROUPS[item.group as GroupId] : GROUPS[classify(item.name)];
  if (g.openByNature || g.openedDays === undefined) return undefined;
  const capped = addDays(toISODate(today), g.openedDays);
  return capped < item.expiresAt ? capped : undefined;
}

export const TWO_FOODS = 'Looks like two foods on one line';

/** Where a line naming two foods splits: "artichoke dip olive oil mayonnaise" → ["artichoke dip", "olive oil mayonnaise"]. */
export function suggestSplit(name: string): [string, string] | undefined {
  const head = name.split(/\s+with\s+/)[0];
  const term = /\b(dip|sauce|spread|juice|yogurt|cheese|mayonnaise|mayo|seasoning|salsa|hummus)\b\s+(\w+\s+\w+.*)$/.exec(head);
  if (!term) return undefined;
  const first = head.slice(0, term.index + term[1].length).trim();
  const g1 = classify(first);
  const g2 = classify(term[2]);
  return g2 !== 'other' && g2 !== g1 ? [first, term[2].trim()] : undefined;
}

/**
 * Likely readings of a garbled date, newest-first by plausibility. Dictation
 * often runs "1-5-2027" together into "15 2027"; we offer Jan 5 and Jan 15.
 */
export function dateCandidates(text: string, today: Date = new Date()): string[] {
  const out = new Set<string>();
  const iso = (y: number, m: number, d: number) => {
    const dt = new Date(y, m - 1, d);
    if (dt.getMonth() !== m - 1 || dt.getDate() !== d) return;
    out.add(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  };
  for (const hit of text.matchAll(/(?:^|[^\d/])(\d{1,4})[\s./-]+(20\d{2})\b/g)) {
    const digits = hit[1];
    const y = Number(hit[2]);
    for (let cut = 1; cut < digits.length; cut++) iso(y, Number(digits.slice(0, cut)), Number(digits.slice(cut)));
    // Just a day: this month or next.
    if (digits.length <= 2) {
      const d = Number(digits);
      iso(y, today.getMonth() + 1, d);
      iso(y, today.getMonth() + 2, d);
    }
  }
  return [...out].slice(0, 4);
}

export function locationHeader(line: string): Location | undefined {
  const m = LOCATION_HEADER.exec(line);
  if (!m) return undefined;
  const w = m[1].toLowerCase();
  if (SPANISH_PLACE[w]) return SPANISH_PLACE[w];
  return w.startsWith('fr') || w === 'refrigerator' ? (w === 'freezer' ? 'freezer' : 'fridge') : 'pantry';
}

export function parseNoteLine(rawLine: string, opts: { location?: Location; today?: Date } = {}): NoteItem | null {
  const today = opts.today ?? new Date();
  const NUM = numPattern();
  const raw = rawLine.replace(/^\s*(?:\\?[-•*·]|\d+[.)])\s+/, '').replace(/^\s*[-–—+]+(?=\d)/, '').trim(); // bullets, "-3 eggs"
  if (!raw || /^list item$/i.test(raw)) return null;
  // Titles like "Fridge chef list" or "Groceries" are not food.
  if (/^[\w' ]{0,30}\b(list|inventory|groceries|grocery list|notes?)\s*:?$/i.test(raw)) return null;
  const issues: string[] = [];
  // Foods with "and" in their names are one food, and half and half isn't half of one ("half
  // and half opened"): held as one word while amounts are read, named again below.
  let t = ` ${holdAndFoods(raw)} `;
  for (const [re, to] of FIXES) t = t.replace(re, to);
  // A half gallon is a size, not half of one left ("milk half gallon", "1/2 gal"): read before
  // dates ("1/2" isn't January 2) and amounts ("half").
  let size: string | undefined;
  if (HALF_GALLON.test(t)) {
    size = 'half gallon';
    t = t.replace(HALF_GALLON, ' ');
  }

  // Notes to self ("already showing some frostbite so should probably be used soon").
  let notes: string | undefined;
  let useSoon = false;
  const note =
    /\b(already showing|showing some|should probably|should be used|needs? to be used|use (?:it )?soon|getting old|going bad|freezer[- ]burn(?:ed)?|frost ?bite)\b.*$|(?:^|\s)(úsal[oa]s? pronto|usar pronto|por vencer|se (?:está|esta) echando a perder|quemad[oa] por (?:el )?congelador).*$/i.exec(t);
  if (note) {
    notes = note[0].trim().replace(/[.,;]+$/, '');
    useSoon = /soon|frost|freezer[- ]burn|going bad|getting old|needs? to be used|pronto|por vencer|echando a perder|congelador/i.test(notes);
    t = t.slice(0, note.index);
  }
  const from = /,?\s*\bfrom\s+([A-Z][a-z]+)\b\s*$/.exec(t.trimEnd() + ' ');
  if (from && !/costco|trader|whole/i.test(from[1])) {
    notes = [notes, `from ${from[1]}`].filter(Boolean).join('; ');
    t = t.slice(0, from.index);
  }

  // Date and kind.
  let printedDate: string | undefined;
  let dateKind: DateKind = 'estimated';
  let markedExpired = false;
  const hit = findDate(t, today);
  if (hit) {
    if (hit.issue) issues.push(hit.issue);
    if (hit.kind === 'expired') markedExpired = true;
    else if (hit.kind) dateKind = hit.kind;
    if (hit.date) {
      printedDate = hit.date;
      if (markedExpired) dateKind = 'use-by';
    } else {
      dateKind = 'estimated';
    }
    t = t.slice(0, hit.start) + ' ' + t.slice(hit.end);
  }

  // Opened / sealed.
  let opened: boolean | undefined;
  if (/\b(un-?opened|unopen|still sealed|sealed|never opened|sin abrir|cerrad[oa]s?|sellad[oa]s?)\b/i.test(t)) {
    opened = false;
    t = t.replace(/\b(un-?opened|unopen|still sealed|sealed|never opened|sin abrir|cerrad[oa]s?|sellad[oa]s?)\b/gi, ' ');
  }
  if (/\b(already\s+)?(opened|open)\b|\b(ya\s+)?abiert[oa]s?\b/i.test(t)) {
    opened = true;
    t = t.replace(/\b(already\s+)?(opened|open)\b|\b(ya\s+)?abiert[oa]s?\b/gi, ' ');
  }

  // Thawed ("ground beef, thawed") says how the food is, not what it is: kept as a note,
  // and the food goes in the fridge, even one bought frozen.
  const thaw = THAWED.exec(t);
  if (thaw) {
    notes = [notes, thaw[0].toLowerCase()].filter(Boolean).join('; ');
    t = t.replace(new RegExp(THAWED.source, 'gi'), ' ');
  }

  // Inline location ("in the freezer").
  let location = opts.location;
  const loc = /\b(?:(?:in|en)\s+(?:the\s+|el\s+|la\s+)?)?(freezer|fridge|refrigerator|pantry|refri|refrigerador|nevera|heladera|congelador|despensa|alacena)\b/i.exec(t);
  if (loc) {
    const w = loc[1].toLowerCase();
    location = SPANISH_PLACE[w] ?? (w === 'freezer' ? 'freezer' : w === 'pantry' ? 'pantry' : 'fridge');
    t = t.replace(loc[0], ' ');
  }

  // How much is left.
  let qtyLevel: QtyLevel = 'full';
  let count: number | undefined;
  const setLevel = (fraction: number) => {
    qtyLevel = fraction >= 0.75 ? 'full' : fraction >= 0.35 ? 'half' : 'little';
    if (opened === undefined) opened = true;
  };
  const frac = FRACTION_LEFT.exec(t);
  const words = /\b(?:about\s+)?(two|one)[- ]thirds?\s*(full|left|gone|remaining)?/i.exec(t);
  const half =
    /\b(?:about\s+)?half(?:\s+a)?(?:\s+(?:bag|box|bottle|jar|block|tub|carton|container|gallon))?\s*(left|gone|full|remaining)?\b|\b(?:queda\s+)?(?:la\s+)?mitad\b|\ba\s+la\s+mitad\b/i.exec(t);
  const little =
    /\b(almost\s+(?:gone|empty|out)|nearly\s+(?:gone|empty)|a\s+little\s+left|(?:one|a)\s+(?:slice|piece|serving|bit)\s+left|queda\s+poco|casi\s+(?:vac[ií]o|vac[ií]a|se\s+acaba|no\s+queda))(?=\s|$|[,.])/i.exec(t);
  if (frac && Number(frac[2]) > 0 && Number(frac[1]) < Number(frac[2])) {
    const f = Number(frac[1]) / Number(frac[2]);
    setLevel(frac[3]?.toLowerCase() === 'gone' ? 1 - f : f);
    t = t.replace(frac[0], ' ');
  } else if (words) {
    const f = words[1].toLowerCase() === 'two' ? 2 / 3 : 1 / 3;
    setLevel(words[2]?.toLowerCase() === 'gone' ? 1 - f : f);
    t = t.replace(words[0], ' ');
  } else if (little) {
    setLevel(0.2);
    t = t.replace(little[0], ' ');
  } else if (half) {
    setLevel(0.5);
    t = t.replace(half[0], ' ');
  }
  // "8 left", "two left", "7 packs left", "2 cans left"
  const left = new RegExp(`\\b${NUM}\\s+(?:(?:packs?|packets?|cans?|bags?|bottles?|jars?|slices?|pieces?|pouches?|boxes?)\\s+)?(?:left|remaining)\\b`, 'i').exec(t);
  if (left) {
    count = num(left[1]);
    t = t.replace(left[0], ' ');
  }

  // Package size and how many.
  // "Two 2.5 lb bags of …", "5 17.6 oz packs", "6 1-lb. pouches", "5 1-pound bags"
  const countSize = new RegExp(`\\b${NUM}\\s+(\\d+(?:\\.\\d+)?)\\s*-?\\s*${UNIT}\\.?\\s*(?:packs?|bags?|pouches?|cans?|bottles?|jars?|box(?:es)?|containers?|blocks?|tubs?|cartons?)?\\b`, 'i').exec(t);
  if (countSize && count === undefined) {
    count = num(countSize[1]);
    size = cleanSize(countSize[2], countSize[3]);
    t = t.replace(countSize[0], ' ');
  }
  // "1 lb. 11 oz", "1 lb 12 oz"
  const compound = new RegExp(`\\b(\\d+)\\s*(lbs?|pounds?)\\.?\\s*,?\\s*(\\d+)\\s*(oz|ounces?)\\.?`, 'i').exec(t);
  if (!size && compound) {
    size = `${compound[1]} lb ${compound[3]} oz`;
    t = t.replace(compound[0], ' ');
  }
  const single = new RegExp(`\\b(${AMOUNT})\\s*-?\\s*${UNIT}\\.?(?=\\s|,|$)`, 'i').exec(t);
  if (!size && single) {
    size = cleanSize(single[1], single[2]);
    t = t.replace(single[0], ' ');
  }
  // "4-packs" (packs of four) → size; "Three pack of", "Two-pack", "Two packs" → count
  // "chicken thighs, 4-packs" = packs of four (size); "Peanut Butter 2-Pack" = two of them.
  const packsOf = /\b(\d+)-packs\b/i.exec(t);
  if (packsOf) {
    size = size ?? `${packsOf[1]}-pack`;
    t = t.replace(packsOf[0], ' ');
  }
  const packOne = /\b(\d+)-pack\b/i.exec(t);
  if (packOne && count === undefined) {
    count = Number(packOne[1]);
    t = t.replace(packOne[0], ' ');
  }
  const dozen = new RegExp(`\\b(?:${NUM}\\s+)?(?:dozen|docenas?)(?:\\s+de)?\\b`, 'i').exec(t);
  if (count === undefined && dozen) {
    count = Math.round((dozen[1] ? num(dozen[1]) : 1) * 12);
    t = t.replace(dozen[0], ' ');
  }
  const countCt = /\b(\d+)\s*(?:-\s*)?(?:ct|count)\b/i.exec(t);
  if (count === undefined && countCt) {
    count = Number(countCt[1]);
    t = t.replace(countCt[0], ' ');
  }
  const packs = new RegExp(`(?:^|\\s)${NUM}\\s*(?:-|\\s)\\s*packs?(?:\\s+of)?\\b`, 'i').exec(t);
  if (count === undefined && packs) {
    count = num(packs[1]);
    t = t.replace(packs[0], ' ');
  }
  const containers = new RegExp(`\\b${NUM}\\s+(?:packs?|packets?|bags?|pouches?|cans?|bottles?|jars?|box(?:es)?|containers?|blocks?|tubs?|cartons?|loaves|slices?)\\b`, 'i').exec(t);
  if (count === undefined && containers) {
    count = num(containers[1]);
    t = t.replace(containers[0], ' ');
  }
  // "a couple of apples", "a few carrots", "un par de aguacates", "unos cuantos huevos".
  const phrase = countPhrase(t.trimStart());
  if (count === undefined && phrase) {
    count = phrase.count;
    t = ` ${phrase.rest}`;
  }
  // A range is its first number: "2-3 eggs", "2 to 3 eggs".
  const range = RANGE.exec(t.trimStart());
  if (count === undefined && range) {
    count = amountValue(range[1]);
    t = ` ${t.trimStart().slice(range[0].length)}`;
  }
  // Leading count: "10 sweet Hawaiian rolls", "Two Philadelphia …", "1.5 blocks …", "2 onions"
  // Not a count when the number is part of the name: "four cheese ravioli", "21 seasoning salute".
  const lead = new RegExp(`^\\s*${NUM}\\s+(?!%|(?:seasoning|spice|cheese|bean|grain|layer|berry|pepper|onion|alarm|minute|leches)\\b)`, 'i').exec(t);
  if (count === undefined && lead && !/^\s*\d{3,}/.test(t)) {
    const n = num(lead[1]);
    // None of it ("0 eggs"), unless the zero is the food's ("0 sugar ketchup").
    if (n === 0 && !ZERO_IN_NAME.test(t.slice(lead[0].length))) return null;
    if (n > 0 && n <= 100) {
      count = n;
      t = t.slice(lead[0].length);
    }
  }
  // How many, after the food: "eggs x2", "eggs (2)".
  const after = COUNT_AFTER.exec(t.trimEnd());
  if (count === undefined && after && after.index > 0 && /\p{L}/u.test(t.slice(0, after.index))) {
    count = Number(after[1] ?? after[2]);
    t = t.slice(0, after.index);
  }
  // None of it: "eggs x0".
  if (count === 0) return null;
  // Trailing count after a comma: "Pedialyte freezer pops, 3"
  const trail = /,\s*(\d{1,2})\s*[.]?\s*$/.exec(t.trimEnd());
  if (count === undefined && trail) {
    count = Number(trail[1]);
    t = t.trimEnd().slice(0, trail.index);
  }
  // Fractional counts: 1.5 blocks → 2, last one half
  let finalCount = count ?? 1;
  if (finalCount % 1 !== 0) {
    const whole = Math.ceil(finalCount);
    const part = finalCount - Math.floor(finalCount);
    finalCount = whole;
    qtyLevel = part >= 0.75 ? 'full' : part >= 0.35 ? 'half' : 'little';
  }

  // Brand.
  let brand: string | undefined;
  for (const [re, label] of BRANDS) {
    if (re.test(t)) {
      brand = brand ?? label;
      t = t.replace(re, ' ');
    }
  }

  // Name.
  t = t.replace(/,?\s*\b(italy|mexico|spain|france|greece|japan|thailand|india|china|korea)\s*$/i, ' ');
  t = t.replace(/\b(microwavable|microwaveable|steamable|ready to eat|family size|value pack|bulk)\b/gi, ' ');
  t = nameAndFoods(t);
  // Classify on the wording as written (plurals, "cans", "pouches" are useful clues).
  const classText = t.replace(/[^a-zA-Z0-9'&\-\s]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  let name = t
    .replace(/\b100%\s*/g, '')
    .replace(FILLER, ' ')
    .replace(/[^a-zA-Z0-9áéíóúüñÁÉÍÓÚÜÑ'&\-\s]/g, ' ')
    .replace(/\s+-\s+|^\s*-\s*|\s*-\s*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  name = name.replace(/^(and|with|&|from)\s+|\s+(and|with|&|from)$/g, '').trim();
  // How a food is kept, with no food: "frozen" on its own.
  if (KEPT_ONLY.test(name)) name = '';
  // A food written in another alphabet ("حليب best by Jan 4") keeps its name as written.
  if (!name) name = otherAlphabetName(t);
  if (!name) {
    issues.push(tr('food.notes.noName'));
    name = raw.toLowerCase();
  }
  // Singular last word for matching ("chicken thighs" → "chicken thigh"), keeping digits ("21 seasoning salute").
  // Spanish names singularize as a whole ("pechugas de pollo" → "pechuga de pollo").
  const es = spanishName(name);
  if (es) name = es;
  else {
    // "chicken thighs (frozen)" is frozen chicken thighs: "frozen" first, so the food is the last word.
    name = frozenFirst(name);
    const nameWords = name.split(' ');
    nameWords[nameWords.length - 1] = normalizeName(nameWords[nameWords.length - 1]) || nameWords[nameWords.length - 1];
    name = nameWords.join(' ');
  }

  name = capName(name);

  // Two foods on one line? ("…jalapeno dip Olive oil mayonnaise")
  if (suggestSplit(name)) issues.push(TWO_FOODS);

  const fromText = classify(classText);
  const group = fromText !== 'other' ? fromText : classify(name);
  const where: Location = location ?? (thaw ? 'fridge' : usualPlace(name, group));
  const { expiresAt, estimated } = computeExpiry({ group, location: where, opened, printedDate, kind: dateKind, today });
  if (markedExpired && !printedDate) {
    // "expired" with no date: already past.
    return {
      raw, name, brand, count: finalCount, qtyLevel, size, opened, location: where, group,
      dateKind: 'use-by', expiresAt: addDays(toISODate(today), -1), expiryEstimated: false, notes, useSoon, issues,
    };
  }
  return {
    raw, name, brand, count: finalCount, qtyLevel, size, opened, location: where, group,
    printedDate, dateKind, expiresAt, expiryEstimated: estimated, notes, useSoon: useSoon || undefined, issues,
  };
}

/**
 * True when `text` names no food, only things about one: a date ("best by Jan 4"), opened,
 * use soon, how much is left, a size or count, or the shop it came from. Quick add uses it
 * to keep "cream cheese, opened, best by Jan 4" as one food. A brand on its own ("Chobani")
 * still names a food.
 */
export function onlyDetails(text: string, opts: { today?: Date } = {}): boolean {
  const item = parseNoteLine(text, opts);
  return !!item && namesNoFood(item);
}

/** True when a line read by parseNoteLine named no food ("best by Jan 4", "12", "Costco"). */
export function namesNoFood(item: NoteItem): boolean {
  if (!item.issues.includes(tr('food.notes.noName'))) return false;
  return !item.brand || STORES.has(item.brand);
}

// ---------- Whole notes ----------

function splitCompound(line: string): string[] {
  // "Oregano - onion salt" → two spices
  const dash = line.split(/\s+-\s+/);
  if (dash.length > 1 && dash.every((p) => classify(p) !== 'other')) return dash;
  // "Pumpkin pie spice, granulated garlic powder" → two spices (only when every part is a spice)
  const comma = line.split(/\s*,\s*/);
  if (comma.length > 1 && comma.every((p) => ['spices', 'blends', 'extracts'].includes(classify(p)))) return comma;
  return [line];
}

/** Two entries are the same food (same place, open state, date): combine counts. */
function sameFood(a: NoteItem, b: NoteItem): boolean {
  return (
    a.name === b.name &&
    a.location === b.location &&
    (a.opened ?? null) === (b.opened ?? null) &&
    (a.printedDate ?? '') === (b.printedDate ?? '') &&
    (!a.size || !b.size || a.size === b.size) &&
    a.qtyLevel === 'full' &&
    b.qtyLevel === 'full'
  );
}

export function parseNote(text: string, opts: { today?: Date; defaultLocation?: Location } = {}): NoteItem[] {
  const today = opts.today ?? new Date();
  let location = opts.defaultLocation;
  const out: NoteItem[] = [];
  for (const line of plainTyped(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const header = locationHeader(line);
    if (header) {
      location = header;
      continue;
    }
    for (const part of splitCompound(line.replace(/^\s*(?:\\?[-•*·])\s+/, ''))) {
      const item = parseNoteLine(part, { location, today });
      if (!item) continue;
      const twin = out.find((o) => sameFood(o, item));
      if (twin) {
        twin.count += item.count;
        twin.size = twin.size ?? item.size;
        twin.brand = twin.brand ?? item.brand;
        twin.raw = `${twin.raw}\n${item.raw}`;
        twin.issues.push(...item.issues);
        continue;
      }
      out.push(item);
    }
  }
  return out;
}
