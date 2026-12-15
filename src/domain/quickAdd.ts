// Parse fast free-text entry like "2 onions, milk, half a bag of spinach and a dozen eggs",
// in English or Spanish ("dos pimientos, leche, media bolsa de espinacas y una docena de huevos").
// Runs fully offline; the AI parser is only a fallback for messy input.

import type { QtyLevel } from './types';
import { holdHalfAndHalf, normalizeName } from './normalize';
import { AMOUNT, amountValue, capName, leadingMeasure, MEASURE, plainTyped } from './typedAmount';

export interface ParsedEntry {
  name: string;
  count: number;
  qtyLevel: QtyLevel;
  /** A measured amount ("1.5 kg", "1/2 cup"): the food's size, not a count. */
  size?: string;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  dozen: 12,
  couple: 2,
  few: 3,
  // Spanish
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  docena: 12,
  par: 2,
};

const CONTAINERS =
  /^(bags?|boxes?|cartons?|cans?|jars?|bottles?|packs?|packages?|bunch(es)?|heads?|loaf|loaves|lbs?|pounds?|oz|ounces?|gallons?|containers?|tubs?|blocks?|sticks?|cloves?|pieces?|slices?)\s+(of\s+)?/;
/** A measure with no amount before it, as in "half a cup of milk". */
const BARE_MEASURE = new RegExp(`^(?:${MEASURE})\\.?\\s+(?:(?:of|de)\\s+)?`, 'i');
/** A count before the food: "2 onions", "3x eggs", "1.5 blocks", "1 1/2 avocados". */
const LEAD_AMOUNT = new RegExp(`^(${AMOUNT})\\s*x?\\s+`);
// Spanish packages and units: "bolsa de espinacas", "1 kilo de arroz", "2 latas de frijoles".
const CONTAINERS_ES =
  /^(bolsas?|cajas?|cart[oó]n(es)?|latas?|frascos?|botellas?|paquetes?|manojos?|cabezas?|kilos?|kg|gramos?|gr|g|litros?|l|libras?|onzas?|galones?|gal[oó]n|envases?|botes?|barras?|dientes?|piezas?|pzas?|rebanadas?|tazas?)\s+(de\s+)?/;

export function parseQuickAdd(text: string): ParsedEntry[] {
  // Half and half is one food, though it has "and" in it and starts with "half".
  return holdHalfAndHalf(plainTyped(text))
    .split(/,|\n|;|\band\b|\by\b|\+/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseOne)
    .filter((e): e is ParsedEntry => e !== null);
}

function parseOne(raw: string): ParsedEntry | null {
  // Bullets and signs: "- milk", "• bread", "-3 eggs".
  let s = raw.toLowerCase().trim().replace(/^[-–—+•*·]+\s*/, '');
  let count = 1;
  let qtyLevel: QtyLevel = 'full';

  // Spanish articles: "el helado", "las fresas".
  s = s.replace(/^(el|la|los|las)\s+/, '');

  // A measured amount is the food's size: "1.5 kg rice", "1/2 cup milk", "a pint of ice cream".
  const measure = leadingMeasure(s);
  if (measure) {
    const name = capName(normalizeName(measure.rest));
    return name ? { name, count: 1, qtyLevel, size: measure.size } : null;
  }
  // "half a", "half an", "half of a", "1/2"; "medio", "media", "la mitad de" (but "media docena" is 6)
  const half = s.match(/^(half(\s+of)?(\s+an?)?|1\/2(\s+an?)?|medio|media(?!\s+docena)|(la\s+)?mitad\s+de(\s+una?)?)\s+/);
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
  // Spanish "unos/unas" (some), and "de" left over after a number.
  s = s.replace(/^(unos|unas|algunos|algunas)\s+/, '');

  // "a dozen" / "2 dozen"
  const dozen = s.match(/^(\d+|a|one|two|half|una|dos|media)?\s*(dozen|docenas?(\s+de)?)\s+/);
  if (dozen) {
    const n = dozen[1];
    count = n === 'half' || n === 'media' ? 6 : n && /\d/.test(n) ? parseInt(n, 10) * 12 : n && NUMBER_WORDS[n] ? NUMBER_WORDS[n] * 12 : 12;
    s = s.slice(dozen[0].length);
  } else {
    const num = s.match(LEAD_AMOUNT);
    const word = s.match(/^([a-z]+)\s+/);
    // "un par de aguacates"
    const pair = s.match(/^un\s+par\s+de\s+/);
    if (pair) {
      count = 2;
      s = s.slice(pair[0].length);
    } else if (num) {
      // 1.5 blocks → 2, the last one half used (as the note reader counts them).
      const n = amountValue(num[1]);
      if (n > 0) {
        const part = n - Math.floor(n);
        count = Math.ceil(n);
        if (part) qtyLevel = part >= 0.75 ? 'full' : part >= 0.35 ? 'half' : 'little';
      }
      s = s.slice(num[0].length);
    } else if (word && NUMBER_WORDS[word[1]] !== undefined) {
      count = NUMBER_WORDS[word[1]];
      s = s.slice(word[0].length);
      s = s.replace(/^(of|de)\s+/, '');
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

  const name = capName(normalizeName(s));
  if (!name) return null;
  return { name, count: Math.max(1, count), qtyLevel };
}
