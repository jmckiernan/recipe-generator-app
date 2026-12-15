// Parse fast free-text entry like "2 onions, milk, half a bag of spinach and a dozen eggs",
// in English or Spanish ("dos pimientos, leche, media bolsa de espinacas y una docena de huevos").
// Runs fully offline; the AI parser is only a fallback for messy input.

import type { QtyLevel } from './types';
import { holdAndFoods, normalizeName } from './normalize';

export interface ParsedEntry {
  name: string;
  count: number;
  qtyLevel: QtyLevel;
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
 * "milk", "eggs". Foods with "and" in their names ("mac and cheese", "half and half") are
 * held as one word (holdAndFoods) and stay one food.
 */
export function quickAddParts(text: string): string[] {
  return holdAndFoods(text)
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
  let s = raw.toLowerCase().trim();
  let count = 1;
  let qtyLevel: QtyLevel = 'full';

  // A half gallon is the size, not half of one: "half gallon of milk" is milk, full. Quick add
  // keeps no size, so it goes.
  s = s.replace(HALF_GALLON, ' ').replace(/\s+/g, ' ').trim();
  // Spanish articles: "el helado", "las fresas".
  s = s.replace(/^(el|la|los|las)\s+/, '');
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
  // Spanish "unos/unas" (some), and "de" left over after a number.
  s = s.replace(/^(unos|unas|algunos|algunas)\s+/, '');

  // "a dozen" / "2 dozen"
  const dozen = s.match(/^(\d+|a|one|two|half|una|dos|media)?\s*(dozen|docenas?(\s+de)?)\s+/);
  if (dozen) {
    const n = dozen[1];
    count = n === 'half' || n === 'media' ? 6 : n && /\d/.test(n) ? parseInt(n, 10) * 12 : n && NUMBER_WORDS[n] ? NUMBER_WORDS[n] * 12 : 12;
    s = s.slice(dozen[0].length);
  } else {
    const num = s.match(/^(\d+)\s*x?\s+/);
    const word = s.match(/^([a-z]+)\s+/);
    // "un par de aguacates"
    const pair = s.match(/^un\s+par\s+de\s+/);
    if (pair) {
      count = 2;
      s = s.slice(pair[0].length);
    } else if (num) {
      count = parseInt(num[1], 10);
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
  }

  const name = normalizeName(s);
  if (!name) return null;
  return { name, count: Math.max(1, count), qtyLevel };
}
