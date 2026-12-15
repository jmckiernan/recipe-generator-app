// Amounts as people type them in the add boxes: "1.5 kg", "1,5 kg", "½ cup", "1 1/2 cups",
// "200g", "a cup of", "half a dozen", "a dozen and a half". Shared by quick add and the note
// reader, so a measure goes in the food's size and never stays in its name.

import { getLanguage } from '../i18n/core';
import { own } from './normalize';

/** The longest food name kept; longer typed text is cut at a word. */
export const NAME_MAX = 80;
/** The most text an add box takes at once (a pasted list; Import list takes longer ones). */
export const TYPED_MAX = 4000;

const VULGAR: Record<string, string> = {
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8', '⅕': '1/5', '⅙': '1/6',
};

const NUMBER: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20,
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  doce: 12, trece: 13, catorce: 14, dieciséis: 16, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20,
};
const NUMBER_WORD = Object.keys(NUMBER).join('|');
/** Spanish numbers that are English words too ("once"; "quince", a fruit): numbers only in Spanish. */
const SPANISH_ONLY: Record<string, number> = { once: 11, quince: 15 };

/** A typed amount: "1 1/2", "1/2", "1.5", "2". */
export const AMOUNT = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?`;

/** A number word up to twenty ("twelve", "doce") as a number; undefined when it isn't one. */
export function numberWord(word: string): number | undefined {
  const w = word.toLowerCase();
  return own(NUMBER, w) ?? (getLanguage() === 'es' ? own(SPANISH_ONLY, w) : undefined);
}

/** The number words for a regex ("a|an|one|…|veinte"), with "once" and "quince" in Spanish. */
export function numberWords(): string {
  return getLanguage() === 'es' ? `${NUMBER_WORD}|${Object.keys(SPANISH_ONLY).join('|')}` : NUMBER_WORD;
}

/**
 * Words after a number that make it part of a food's name, not how many: "four cheese
 * ravioli", "seven layer dip", "three bean salad", "five spice", "tres leches".
 */
export const NAMED_BY_NUMBER = /^(?:seasoning|spice|cheese|bean|grain|layer|berry|alarm|minute|leches)\b/i;

const HOW_MANY: Record<string, number> = { couple: 2, pair: 2, few: 3, several: 3, par: 2, varios: 3, varias: 3 };
const COUNT_PHRASE =
  /^(?:(?:an?|un|una)\s+)?(couple|pair|few|several|par|varios|varias)(?:\s+(?:of|de))?\s+|^(?:unos|unas)\s+(?:cuantos|cuantas|pocos|pocas)(?:\s+de)?\s+/i;

/**
 * How many a phrase at the start of a food says, without a number: "a couple of apples" (2),
 * "a few carrots" (3), "several", "un par de" (2), "unos cuantos" (3). With the text after it.
 */
export function countPhrase(text: string): { count: number; rest: string } | undefined {
  const m = COUNT_PHRASE.exec(text);
  if (!m) return undefined;
  return { count: m[1] ? HOW_MANY[m[1].toLowerCase()] : 3, rest: text.slice(m[0].length) };
}

/** A range at the start, read as its first number: "2-3 eggs", "2 to 3 eggs", "2 o 3 huevos". */
export const RANGE = new RegExp(String.raw`^(${AMOUNT})\s*(?:-|–|—|to|or|a|o)\s*(?:${AMOUNT})(?=\s)`, 'i');

/** After a zero, words that make it part of the food's name: "0 sugar ketchup", "0 calorie soda". */
export const ZERO_IN_NAME = /^(?:sugar|calories?|cals?|carbs?|fat|sodium|salt|alcohol|proof)\b/i;

/** How many, written after the food: "eggs x2", "eggs ×2", "eggs (2)", "eggs (x2)". */
export const COUNT_AFTER = /(?:\s[x×]\s*(\d{1,3})|\s*\(\s*[x×]?\s*(\d{1,3})\s*\))\s*$/i;

/** "1 1/2" → 1.5, "1/2" → 0.5, "2" → 2, "two" → 2; NaN when it isn't an amount. */
export function amountValue(text: string): number {
  const s = text.trim().toLowerCase();
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
  if (mixed) return Number(mixed[3]) ? Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]) : NaN;
  const frac = /^(\d+)\/(\d+)$/.exec(s);
  if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : NaN;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  return numberWord(s) ?? NaN;
}

/** "1/2", "3/4", "1/8": a fraction someone would write as an amount (not "12/20", a date). */
export function looksLikeFraction(numerator: number, denominator: number): boolean {
  return numerator > 0 && numerator < denominator && [2, 3, 4, 8].includes(denominator);
}

/** Measured units (weight, volume, kitchen measures), English and Spanish, as typed. */
export const MEASURE = [
  String.raw`fl\.?\s*oz`, String.raw`fluid\s+ounces?`, 'oz', 'ounces?', 'onzas?',
  'lbs?', 'pounds?', 'libras?',
  'kgs?', 'kilos?', 'kilograms?', 'kilogramos?',
  'grams?', 'gramos?', 'grs?', 'g',
  'ml', 'milliliters?', 'millilitres?', 'mililitros?',
  'liters?', 'litres?', 'litros?', 'l',
  'gal', 'gallons?', 'gal[oó]n', 'galones',
  'qt', 'quarts?', 'pt', 'pints?',
  // Not the cup in "cup noodles" (and the word boundary keeps "cupcakes").
  String.raw`cups?(?!\s+(?:of\s+)?(?:noodles?|ramen)\b)`, 'tazas?',
  'tbsps?', 'tablespoons?', 'cucharadas?', 'tsps?', 'teaspoons?', 'cucharaditas?',
].join('|');

const UNIT_LABEL: Record<string, string> = {
  ounce: 'oz', ounces: 'oz', onza: 'oz', onzas: 'oz', 'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz',
  lbs: 'lb', pound: 'lb', pounds: 'lb', libra: 'lb', libras: 'lb',
  kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', kilogramo: 'kg', kilogramos: 'kg',
  gram: 'g', grams: 'g', gramo: 'g', gramos: 'g', gr: 'g', grs: 'g',
  milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml', mililitro: 'ml', mililitros: 'ml',
  liter: 'l', liters: 'l', litre: 'l', litres: 'l', litro: 'l', litros: 'l',
  gallon: 'gal', gallons: 'gal', galón: 'gal', galon: 'gal', galones: 'gal',
  quart: 'qt', quarts: 'qt', pint: 'pt', pints: 'pt',
  tbsps: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tsps: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
};

/** A food's size as the app shows it: "12", "ounces" → "12 oz"; "1/2", "cup" → "1/2 cup". */
export function sizeLabel(amount: string, unit: string): string {
  const u = unit.toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
  return `${amount.trim().replace(/\s+/g, ' ')} ${UNIT_LABEL[u] ?? u}`;
}

const MEASURE_AT_START = new RegExp(
  String.raw`^(?:(${AMOUNT})\s*-?\s*|(${NUMBER_WORD})\s+)(${MEASURE})\.?(?:\s+(?:of|de)\b)?(?=\s|$)`,
  'i',
);

/** A measured amount at the start of a food: "1.5 kg rice" → { size: '1.5 kg', rest: 'rice' }. */
export function leadingMeasure(text: string): { size: string; rest: string } | undefined {
  const m = MEASURE_AT_START.exec(text);
  if (!m) return undefined;
  const amount = m[1] ?? String(NUMBER[m[2].toLowerCase()]);
  return { size: sizeLabel(amount, m[3]), rest: text.slice(m[0].length).trim() };
}

/** Digits from other writing systems: Arabic (٠-٩), Persian (۰-۹) and full width (０-９). */
const OTHER_DIGITS = /[٠-٩۰-۹０-９]/g;
function asciiDigit(d: string): string {
  const c = d.codePointAt(0) ?? 0;
  return String(c - (c >= 0xff10 ? 0xff10 : c >= 0x06f0 ? 0x06f0 : 0x0660));
}

/** "dozen" with an amount before it, worked out: "1/2" → 6, "1.5" → 18. */
const dozens = (amount: string) => String(Math.round(amountValue(amount) * 12));

/**
 * Typed text made plain for the readers: no markup ("<b>milk</b>"), digits and fractions in
 * ASCII ("１２" → "12", "1½" → "1 1/2"), a decimal comma read as a point ("1,5 kg") and dozens
 * worked out ("a half dozen eggs" → "6 eggs", "a dozen and a half" → 18, "1.5 dozen" → 18).
 * The readers split foods on commas and "and", so this comes first.
 */
export function plainTyped(text: string): string {
  return (
    text
      // Markup is only text here: drop the tags, keep what's between them.
      .replace(/<\/?[a-z][^<>]*>/gi, ' ')
      // Digits as other keyboards type them: "١٢" (Arabic), "۱۲" (Persian), "１２" (full width) → "12".
      .replace(OTHER_DIGITS, asciiDigit)
      // ½ ⅓ ¾ …, and after a whole number a mixed number ("1½" → "1 1/2").
      .replace(/(\d?)\s*([½⅓⅔¼¾⅛⅜⅝⅞⅕⅙])/g, (_, whole: string, f: string) => `${whole ? `${whole} ` : ' '}${VULGAR[f]}`)
      // 1,000 g (thousands), then 1,5 kg (a decimal comma).
      .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
      .replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2')
      // A dozen and a half (before "and" splits it in two).
      .replace(/\b(?:(a|one|\d+)\s+)?dozen\s+and\s+a\s+half(?:\s+of)?\b/gi, (_, n?: string) => String((n && /\d/.test(n) ? Number(n) : 1) * 12 + 6))
      .replace(/\b(?:una\s+)?docena\s+y\s+media(?:\s+de)?\b/gi, '18')
      .replace(/\b(?:an?\s+)?(?:half\s+(?:a\s+)?|1\/2\s+(?:a\s+)?)dozen\b/gi, '6')
      .replace(/\bmedia\s+docena(?:\s+de)?\b/gi, '6')
      .replace(new RegExp(String.raw`\b(${AMOUNT})\s+dozen\b`, 'gi'), (_, n: string) => dozens(n))
      // "One and a half pounds", "two and a half onions", "dos y medio kilos".
      .replace(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+and\s+a\s+half\b/gi, (_, n: string) => `${amountValue(n)}.5`)
      .replace(/\b(\d+|un|uno|una|dos|tres|cuatro|cinco)\s+y\s+medi[oa]\b/gi, (_, n: string) => `${amountValue(n)}.5`)
  );
}

/** A food name kept to NAME_MAX characters, cut at a word when there's one to cut at. */
export function capName(name: string): string {
  if (name.length <= NAME_MAX) return name;
  const cut = name.slice(0, NAME_MAX);
  const space = cut.lastIndexOf(' ');
  return (space > NAME_MAX / 2 ? cut.slice(0, space) : cut).trim();
}
