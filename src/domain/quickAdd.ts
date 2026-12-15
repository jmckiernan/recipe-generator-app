// Parse fast free-text entry like "2 onions, milk, half a bag of spinach and a dozen eggs",
// in English or Spanish ("dos pimientos, leche, media bolsa de espinacas y una docena de huevos").
// Runs fully offline; the AI parser is only a fallback for messy input.

import type { QtyLevel } from './types';
import { holdAndFoods, normalizeName } from './normalize';
import {
  AMOUNT,
  amountValue,
  capName,
  COUNT_AFTER,
  countPhrase,
  leadingMeasure,
  MEASURE,
  NAMED_BY_NUMBER,
  numberWord,
  plainTyped,
  RANGE,
  ZERO_IN_NAME,
} from './typedAmount';

export interface ParsedEntry {
  name: string;
  count: number;
  qtyLevel: QtyLevel;
  /** A measured amount ("1.5 kg", "1/2 cup"): the food's size, not a count. */
  size?: string;
}

/** "a", "un": one of something (and "a couple of", "a dozen" say how many). */
const ONE = new Set(['a', 'an', 'un', 'una']);
/** Articles that only name the food: "the milk", "el helado", "las fresas". */
const THE = /^(the|el|la|los|las)\s+/;
/** How many, as "x2" before the food: "x2 eggs". */
const TIMES_BEFORE = /^[x×]\s*(\d{1,3})\s+/;
/** What names no food on its own: an article, a joining word, a word that only counts. */
const NOT_A_FOOD = new Set([
  'a', 'an', 'the', 'some', 'of', 'and', 'or', 'half', 'el', 'la', 'los', 'las', 'lo', 'un', 'una', 'uno', 'unos', 'unas',
  'algunos', 'algunas', 'de', 'del', 'y', 'o', 'medio', 'media', 'mitad', 'dozen', 'docena',
]);

const CONTAINERS =
  /^(bags?|boxes?|cartons?|cans?|jars?|bottles?|packs?|packages?|bunch(es)?|heads?|loaf|loaves|lbs?|pounds?|oz|ounces?|gallons?|containers?|tubs?|blocks?|sticks?|cloves?|pieces?|slices?)\s+(of\s+)?/;
/** A measure with no amount before it, as in "half a cup of milk". */
const BARE_MEASURE = new RegExp(`^(?:${MEASURE})\\.?\\s+(?:(?:of|de)\\s+)?`, 'i');
/** A count before the food: "2 onions", "3x eggs", "1.5 blocks", "1 1/2 avocados". */
const LEAD_AMOUNT = new RegExp(`^(${AMOUNT})\\s*x?\\s+`);
// Spanish packages and units: "bolsa de espinacas", "1 kilo de arroz", "2 latas de frijoles".
const CONTAINERS_ES =
  /^(bolsas?|cajas?|cart[oó]n(es)?|latas?|frascos?|botellas?|paquetes?|manojos?|cabezas?|kilos?|kg|gramos?|gr|g|litros?|l|libras?|onzas?|galones?|gal[oó]n|envases?|botes?|barras?|dientes?|piezas?|pzas?|rebanadas?|tazas?)\s+(de\s+)?/;

/** "half", "a half", "half a", "1/2" (not in "1 1/2") or "½", before "gallon". */
const HALF_OF = String.raw`\b(?:an?\s+)?half[\s-]+(?:an?\s+)?|(?<![\d/][\s-]*)\b1\/2[\s-]*|½[\s-]*`;
/** How much is left: "half a gallon left", "half a gallon of milk left". */
const LEFT = String.raw`(?:\s+of(?:\s+[\w'’]+){1,3})?\s*(?:left|gone|remaining)\b`;

/**
 * A half gallon, the size of a carton or jug of milk, however it's written: "half gallon",
 * "half-gallon", "a half gallon", "half a gallon", "1/2 gal", "½ gallon", "medio galón". Not
 * "half a gallon (of milk) left", which is how much is left. Takes the "of" after it along
 * ("half gallon of milk").
 */
export const HALF_GALLON = new RegExp(
  String.raw`(?:${HALF_OF})gal(?:lon)?s?\b\.?(?!${LEFT})(?:\s+of\b)?|\bmedios?\s+gal(?:ones|[oó]n)\b(?:\s+de\b)?`,
  'i',
);

/** What separates foods: commas, new lines, "+", "and" ("y"), but not the "-and-" in "mac-and-cheese". */
const BREAKS = /,|\n|;|(?<!-)\band\b(?!-)|\by\b|\+/i;

/**
 * Typed or spoken text split into its foods' text: "2 onions, milk and eggs" → "2 onions",
 * "milk", "eggs". Markup and other scripts' digits are read first (plainTyped). Foods with
 * "and" in their names ("mac and cheese", "half and half") are held as one word
 * (holdAndFoods) and stay one food.
 */
export function quickAddParts(text: string): string[] {
  return holdAndFoods(plainTyped(text))
    .split(BREAKS)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseQuickAdd(text: string): ParsedEntry[] {
  return quickAddParts(text)
    .map(parseOne)
    .filter((e): e is ParsedEntry => e !== null);
}

function parseOne(raw: string): ParsedEntry | null {
  // Bullets and signs: "- milk", "• bread", "-3 eggs".
  let s = raw.toLowerCase().trim().replace(/^[-–—+•*·]+\s*/, '');
  let count: number | undefined;
  let qtyLevel: QtyLevel = 'full';

  // How many, written after the food: "eggs x2", "eggs (2)". Plural marks: "apple(s)".
  const after = COUNT_AFTER.exec(s);
  const countAfter = after && after.index > 0 ? Number(after[1] ?? after[2]) : undefined;
  if (after && countAfter !== undefined) s = s.slice(0, after.index);
  s = s.replace(/\((?:e?s)\)(?=\s|$)/g, '').trim();

  // A half gallon is the size, not half of one: "half gallon of milk" is milk, full.
  let size: string | undefined;
  if (HALF_GALLON.test(s)) {
    size = 'half gallon';
    s = s.replace(HALF_GALLON, ' ').replace(/\s+/g, ' ').trim();
  }
  // Articles: "the milk", "el helado", "las fresas".
  s = s.replace(THE, '');
  // A range is its first number: "2-3 eggs" → 2 eggs, "1-2 cups of milk" → 1 cup.
  s = s.replace(RANGE, '$1');

  // A measured amount is the food's size: "1.5 kg rice", "1/2 cup milk", "a pint of ice cream".
  const measure = leadingMeasure(s);
  if (measure) {
    const name = foodName(measure.rest);
    return name && countAfter !== 0 ? { name, count: countAfter ?? 1, qtyLevel, size: measure.size } : null;
  }
  // "half a", "half an", "half of a", "1/2"; "medio", "media", "la mitad de" (but "media docena"
  // is 6, and "media crema" is a cream, like half and half).
  const half = s.match(/^(half(\s+of)?(\s+an?)?|1\/2(\s+an?)?|medio|media(?!\s+(?:docena|crema))|(la\s+)?mitad\s+de(\s+una?)?)\s+/);
  if (half) {
    qtyLevel = 'half';
    s = s.slice(half[0].length);
  }
  // "a little", "some", "a bit of"
  const little = s.match(/^(a\s+little(\s+bit)?(\s+of)?|a\s+bit\s+of|some\s+leftover|bit\s+of|un\s+poco\s+de|un\s+poquito\s+de|poquito\s+de)\s+/);
  if (little) {
    qtyLevel = 'little';
    s = s.slice(little[0].length);
  }
  if (/^some\s+/.test(s)) s = s.replace(/^some\s+/, '');

  // "a dozen" / "2 dozen"
  const dozen = s.match(/^(\d+|a|one|two|half|una|dos|media)?\s*(dozen|docenas?(\s+de)?)\s+/);
  // "a couple of apples", "a few carrots", "un par de aguacates", "unos cuantos huevos".
  const phrase = countPhrase(s);
  if (dozen) {
    const n = dozen[1];
    count = n === 'half' || n === 'media' ? 6 : n && /\d/.test(n) ? parseInt(n, 10) * 12 : n ? (numberWord(n) ?? 1) * 12 : 12;
    s = s.slice(dozen[0].length);
  } else if (phrase) {
    count = phrase.count;
    s = phrase.rest;
  } else {
    // Spanish "unos/unas" (some).
    s = s.replace(/^(unos|unas|algunos|algunas)\s+/, '');
    const num = s.match(LEAD_AMOUNT);
    const times = s.match(TIMES_BEFORE);
    const word = /^(\p{L}+)\s+/u.exec(s);
    const wordCount = word ? numberWord(word[1]) : undefined;
    if (num) {
      // 1.5 blocks → 2, the last one half used (as the note reader counts them). None is
      // none ("0 eggs"), unless the zero is the food's ("0 sugar ketchup").
      const n = amountValue(num[1]);
      if (n === 0 && !ZERO_IN_NAME.test(s.slice(num[0].length))) return null;
      if (n > 0) {
        const part = n - Math.floor(n);
        count = Math.ceil(n);
        if (part) qtyLevel = part >= 0.75 ? 'full' : part >= 0.35 ? 'half' : 'little';
      }
      s = s.slice(num[0].length);
    } else if (times) {
      count = Number(times[1]);
      s = s.slice(times[0].length);
    } else if (word && wordCount !== undefined) {
      // "twelve eggs", "doce huevos"; but "four cheese ravioli" and "tres leches" are names.
      const rest = s.slice(word[0].length);
      if (ONE.has(word[1]) || !NAMED_BY_NUMBER.test(rest)) {
        count = wordCount;
        s = rest.replace(/^(of|de)\s+/, '');
      }
    }
  }

  // Strip containers/units: "bag of spinach" → "spinach"
  if (CONTAINERS.test(s)) {
    s = s.replace(CONTAINERS, '');
    // "2 bags of spinach" means two units of spinach; keep count.
  } else if (CONTAINERS_ES.test(s)) {
    s = s.replace(CONTAINERS_ES, '');
  } else if (BARE_MEASURE.test(s)) {
    s = s.replace(BARE_MEASURE, '');
  }

  // How many after the food counts when none came before it; none is none ("eggs x0").
  count ??= countAfter;
  if (count === 0) return null;
  const name = foodName(s);
  if (!name) return null;
  return { name, count: Math.max(1, count ?? 1), qtyLevel, ...(size ? { size } : {}) };
}

/**
 * The food's name, or '' when what's left names no food: a number ("12"), an article ("a",
 * "the") or a word that only counts ("dozen", "twelve").
 */
function foodName(text: string): string {
  // "mac & cheese" keeps its "and".
  const name = capName(normalizeName(text.replace(/\s+&\s+/g, ' and ')));
  if (!/\p{L}/u.test(name) || NOT_A_FOOD.has(name) || numberWord(name) !== undefined || countPhrase(`${name} `)) return '';
  return name;
}
