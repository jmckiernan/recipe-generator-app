// US / metric units and servings scaling, for display only. The stored recipe
// (ingredient names, `use`, and the amount text) never changes: matching against
// My Food keeps using the original. These functions take the original text and
// return what to show.
//
//   displayAmount('1½ cups', 'flour', 1, 'metric')   → '190 g'
//   displayAmount('2 cups', 'milk', 1, 'metric')     → '475 ml'
//   displayAmount('2', 'egg', 1.25, 'us')            → '3'        (whole eggs)
//   displayAmount('3', 'egg', 0.5, 'us', { halfEggs: true }) → '1½' (bakes: beat one, use half)
//   displayAmount('1½ cups', 'flour', 1, 'us', { weigh: true }) → '190 g' (bake by weight)
//   convertTemperatures('Bake at 350°F', 'metric')   → 'Bake at 175°C'
//
// Volume ↔ volume and weight ↔ weight always convert. Volume ↔ weight only for
// foods in DENSITY below; anything else keeps its kind of unit. Teaspoons and
// tablespoons are the same spoons everywhere, so they stay as spoons.

import { ES, UNITS, formatQty, parseNum, plural, scaleStepText, singular } from './scale';
import { getLanguage } from '../i18n';
import { own } from './normalize';

export type UnitSystem = 'us' | 'metric';

// Countries that cook in cups and ounces. Everyone else uses grams and millilitres.
const US_REGIONS = new Set(['US', 'LR', 'MM', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM']);

/** The device's locale, e.g. "en-US". Undefined if the runtime can't tell. */
export function deviceLocale(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale;
  } catch {
    return undefined;
  }
}

/** "en-US" → US units, "en-GB" / "de-DE" / "fr-CA" → metric. No region: US. */
export function unitSystemForLocale(locale: string | undefined): UnitSystem {
  if (!locale) return 'us';
  const parts = locale.replace(/_/g, '-').split('-');
  const region = parts.slice(1).find((p) => /^[A-Za-z]{2}$/.test(p) || /^\d{3}$/.test(p));
  if (!region) return 'us';
  return US_REGIONS.has(region.toUpperCase()) ? 'us' : 'metric';
}

/** Your setting, or the device's locale when you haven't picked one. */
export function unitSystemFor(setting: UnitSystem | undefined, locale: string | undefined = deviceLocale()): UnitSystem {
  return setting ?? unitSystemForLocale(locale);
}

// ---- Units ----

type UnitKind = 'spoon' | 'usVol' | 'metricVol' | 'usWt' | 'metricWt';
interface UnitDef {
  id: string;
  kind: UnitKind;
  /** Millilitres or grams in one. */
  base: number;
}

const ML_PER_CUP = 236.588;
const DEFS: Record<string, UnitDef> = {
  tsp: { id: 'tsp', kind: 'spoon', base: 4.92892 },
  tbsp: { id: 'tbsp', kind: 'spoon', base: 14.7868 },
  floz: { id: 'fl oz', kind: 'usVol', base: 29.5735 },
  cup: { id: 'cup', kind: 'usVol', base: ML_PER_CUP },
  pint: { id: 'pint', kind: 'usVol', base: 473.176 },
  quart: { id: 'quart', kind: 'usVol', base: 946.353 },
  gallon: { id: 'gallon', kind: 'usVol', base: 3785.41 },
  ml: { id: 'ml', kind: 'metricVol', base: 1 },
  l: { id: 'L', kind: 'metricVol', base: 1000 },
  oz: { id: 'oz', kind: 'usWt', base: 28.3495 },
  lb: { id: 'lb', kind: 'usWt', base: 453.592 },
  g: { id: 'g', kind: 'metricWt', base: 1 },
  kg: { id: 'kg', kind: 'metricWt', base: 1000 },
};

const ALIASES: Record<string, keyof typeof DEFS> = {
  tsp: 'tsp', tsps: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
  tbsp: 'tbsp', tbsps: 'tbsp', tbs: 'tbsp', tbl: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  'fl oz': 'floz', floz: 'floz', 'fluid ounce': 'floz', 'fluid ounces': 'floz',
  cup: 'cup', cups: 'cup',
  pint: 'pint', pints: 'pint', pt: 'pint',
  quart: 'quart', quarts: 'quart', qt: 'quart',
  gallon: 'gallon', gallons: 'gallon', gal: 'gallon',
  ml: 'ml', mls: 'ml', milliliter: 'ml', milliliters: 'ml', millilitre: 'ml', millilitres: 'ml',
  l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  g: 'g', gram: 'g', grams: 'g',
  kg: 'kg', kgs: 'kg', kilogram: 'kg', kilograms: 'kg',
};

function unitOf(word: string | undefined): UnitDef | undefined {
  if (!word) return undefined;
  const key = word.toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ').replace(/^fl\.? ?oz$/, 'fl oz');
  const id = own(ALIASES, key);
  return id ? DEFS[id] : undefined;
}

// ---- Densities: grams in one US cup ----
// Only foods with a well-known, steady weight per cup. Spooned-and-levelled
// flour, packed brown sugar, uncooked grains. `raw`: only for the uncooked
// food ("3 cups cooked rice" stays in cups / ml). `gramsOnly`: cups → grams, but
// grams stay grams in US units ("225 g mozzarella" is a ball, not 2 cups shredded).

const DENSITY: { food: string; g: number; raw?: boolean; gramsOnly?: boolean }[] = [
  { food: 'flour', g: 125 },
  { food: 'all-purpose flour', g: 125 },
  { food: 'bread flour', g: 130 },
  { food: 'whole wheat flour', g: 120 },
  { food: 'self-rising flour', g: 125 },
  { food: 'sugar', g: 200 },
  { food: 'granulated sugar', g: 200 },
  { food: 'white sugar', g: 200 },
  { food: 'brown sugar', g: 213 },
  { food: 'powdered sugar', g: 120 },
  { food: 'icing sugar', g: 120 },
  { food: 'confectioners sugar', g: 120 },
  { food: 'butter', g: 227 },
  { food: 'rice', g: 185, raw: true },
  { food: 'white rice', g: 185, raw: true },
  { food: 'brown rice', g: 190, raw: true },
  { food: 'quinoa', g: 170, raw: true },
  { food: 'lentil', g: 200, raw: true },
  { food: 'oat', g: 90, raw: true },
  { food: 'rolled oat', g: 90, raw: true },
  { food: 'cocoa powder', g: 85 },
  { food: 'cornstarch', g: 128 },
  { food: 'honey', g: 340 },
  { food: 'maple syrup', g: 315 },
  { food: 'peanut butter', g: 258 },
  { food: 'chocolate chip', g: 170 },
  { food: 'breadcrumb', g: 108 },
  { food: 'panko', g: 60 },
  { food: 'parmesan', g: 100, gramsOnly: true },
  { food: 'cheddar', g: 113, gramsOnly: true },
  { food: 'mozzarella', g: 113, gramsOnly: true },
  { food: 'cheese', g: 113, gramsOnly: true },
  { food: 'cream cheese', g: 232, gramsOnly: true },
  { food: 'cottage cheese', g: 225, gramsOnly: true },
  { food: 'ricotta', g: 246, gramsOnly: true },
  // Baking, from King Arthur's ingredient weight chart (grams in one cup).
  { food: 'cake flour', g: 120 },
  { food: 'pastry flour', g: 106 },
  { food: 'almond flour', g: 96 },
  { food: 'almond meal', g: 84 },
  { food: 'coconut flour', g: 128 },
  { food: 'oat flour', g: 92 },
  { food: 'rice flour', g: 142 },
  { food: 'chickpea flour', g: 85 },
  { food: 'gluten-free flour', g: 156 },
  { food: 'cornmeal', g: 138 },
  { food: 'masa harina', g: 93 },
  { food: 'semolina', g: 163 },
  { food: 'semolina flour', g: 163 },
  { food: 'baking mix', g: 120 },
  { food: 'turbinado sugar', g: 180 },
  { food: 'demerara sugar', g: 220 },
  { food: 'coconut sugar', g: 154 },
  { food: 'steel-cut oat', g: 140, raw: true },
  { food: 'steel cut oat', g: 140, raw: true },
  { food: 'mini chocolate chip', g: 177 },
  { food: 'chocolate chunk', g: 170 },
  { food: 'butterscotch chip', g: 170 },
  { food: 'peanut butter chip', g: 170 },
  { food: 'toffee bit', g: 156 },
  { food: 'shredded coconut', g: 85 },
  { food: 'coconut flake', g: 60 },
  { food: 'graham cracker crumb', g: 100 },
  { food: 'cookie crumb', g: 85 },
  { food: 'mini marshmallow', g: 43 },
  { food: 'shortening', g: 184 },
  { food: 'walnut', g: 113 },
  { food: 'pecan', g: 113 },
  { food: 'sliced almond', g: 86 },
  { food: 'slivered almond', g: 114 },
  { food: 'almond', g: 142 },
  { food: 'hazelnut', g: 142 },
  { food: 'cashew', g: 113 },
  { food: 'peanut', g: 142 },
  { food: 'pistachio', g: 120 },
  { food: 'pine nut', g: 142 },
  { food: 'macadamia nut', g: 149 },
  { food: 'raisin', g: 149 },
  { food: 'dried cranberry', g: 114 },
  { food: 'flaxseed meal', g: 100 },
  { food: 'ground flaxseed', g: 100 },
  { food: 'chia seed', g: 148 },
  { food: 'sesame seed', g: 142 },
].sort((a, b) => b.food.length - a.food.length);

/** Grams per cup for a food, if it's in the table. "rice vinegar" isn't rice; "brown rice" is. */
export function densityFor(food: string | undefined, context = '', toCups = false): number | undefined {
  if (!food) return undefined;
  // The last word singular: "oats" → oat, "dried cranberries" → dried cranberry.
  const name = food.toLowerCase().trim().replace(/\S+$/, (w) => singular(w));
  const hit = DENSITY.find((d) => name === d.food || name.endsWith(` ${d.food}`));
  if (!hit || (toCups && hit.gramsOnly)) return undefined;
  if (hit.raw && /\bcooked\b/i.test(`${food} ${context}`) && !/\buncooked\b|\bdry\b|\braw\b/i.test(`${food} ${context}`)) return undefined;
  return hit.g;
}

/** A density-table food at the start of some text: "of flour, sifted" → flour. */
function densityAtStart(text: string, toCups: boolean): number | undefined {
  const t = text.toLowerCase().replace(/^\s*(?:of\s+)?(?:the\s+)?/, '');
  const words = t.split(/[^a-z-]+/).filter(Boolean).slice(0, 3);
  for (let n = words.length; n > 0; n--) {
    const g = densityFor(words.slice(0, n).join(' '), t, toCups);
    if (g) return g;
  }
  return undefined;
}

// ---- Kitchen-friendly rounding ----

const nearest = (v: number, step: number) => Math.round(v / step) * step;

const CUP_FRACS = [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1];
/** ¼, ⅓, ½, ⅔, ¾ cups; ⅛ only under a quarter; halves from 4 cups up. */
function roundCups(v: number): number {
  if (v >= 4) return nearest(v, 0.5);
  if (v < 0.19) return Math.max(0.125, nearest(v, 0.125));
  const whole = Math.floor(v);
  const part = v - whole;
  let best = CUP_FRACS[0];
  for (const f of CUP_FRACS) if (Math.abs(part - f) < Math.abs(part - best)) best = f;
  return whole + best;
}
/** ⅛, ¼, then quarters: spoons in a set. */
const roundTsp = (v: number) => (v < 0.19 ? 0.125 : v < 0.375 ? 0.25 : nearest(v, 0.25));
const roundTbsp = (v: number) => Math.max(0.5, nearest(v, 0.5));
const roundOz = (v: number) => (v < 4 ? Math.max(0.5, nearest(v, 0.5)) : Math.round(v));
const roundLb = (v: number) => Math.max(0.25, nearest(v, 0.25));
function roundMetric(v: number): number {
  if (v < 10) return Math.max(1, Math.round(v));
  if (v < 200) return nearest(v, 5);
  if (v < 500) return nearest(v, 10);
  return nearest(v, 25);
}

function roundSameUnit(v: number, unit: UnitDef): number {
  switch (unit.id) {
    case 'tsp':
      return roundTsp(v);
    case 'tbsp':
      return roundTbsp(v);
    case 'cup':
      return roundCups(v);
    case 'fl oz':
    case 'oz':
      return roundOz(v);
    case 'lb':
    case 'pint':
    case 'quart':
    case 'gallon':
      return roundLb(v);
    case 'L':
    case 'kg':
      return Math.max(0.1, Math.round(v * 10) / 10);
    default:
      return roundMetric(v);
  }
}

// Counted things you can't buy or use part of.
const WHOLE = new Set([
  'egg', 'clove', 'can', 'slice', 'tortilla', 'bun', 'link', 'fillet', 'breast', 'thigh', 'patty', 'leaf', 'sprig', 'jar', 'bag',
  'package', 'packet', 'box', 'bottle', 'carton', 'tostada', 'drumstick', 'wing', 'strip', 'piece', 'sheet', 'pita', 'roll', 'bagel',
  'muffin', 'cookie', 'shrimp', 'scallop', 'sausage', 'hot dog', 'meatball', 'container', 'tea bag',
]);

const isWholeWord = (word: string | undefined) => !!word && WHOLE.has(singular(word.toLowerCase()));
const isCountWord = (word: string) => {
  const w = singular(word.toLowerCase());
  return WHOLE.has(w) || UNITS.has(w) || ES.has(w);
};

/** Counts: whole eggs and cloves; other things to the nearest half (or quarter under one). */
export function roundCount(v: number, whole: boolean): number {
  if (whole) return Math.max(1, Math.round(v));
  if (v < 1) return Math.max(0.25, nearest(v, 0.25));
  return nearest(v, 0.5);
}

// ---- Formatting a converted measure ----

const fmtMetric = (v: number) => String(Math.round(v * 10) / 10);

interface Measure {
  values: number[];
  unit: UnitDef;
}

/** Pick the unit to show and round, for a quantity in millilitres (US). */
function usVolume(ml: number[]): Measure {
  const top = Math.max(...ml);
  if (top < DEFS.tbsp.base * 0.95) return { unit: DEFS.tsp, values: ml.map((v) => roundTsp(v / DEFS.tsp.base)) };
  if (top < ML_PER_CUP / 4 - 1) return { unit: DEFS.tbsp, values: ml.map((v) => roundTbsp(v / DEFS.tbsp.base)) };
  return { unit: DEFS.cup, values: ml.map((v) => roundCups(v / ML_PER_CUP)) };
}
function usWeight(g: number[]): Measure {
  const top = Math.max(...g);
  if (top < DEFS.lb.base * 0.95) return { unit: DEFS.oz, values: g.map((v) => roundOz(v / DEFS.oz.base)) };
  return { unit: DEFS.lb, values: g.map((v) => roundLb(v / DEFS.lb.base)) };
}
function metricVolume(ml: number[]): Measure {
  if (Math.max(...ml) >= 1000) return { unit: DEFS.l, values: ml.map((v) => Math.max(0.1, Math.round(v / 100) / 10)) };
  return { unit: DEFS.ml, values: ml.map(roundMetric) };
}
function metricWeight(g: number[]): Measure {
  if (Math.max(...g) >= 1000) return { unit: DEFS.kg, values: g.map((v) => Math.max(0.1, Math.round(v / 100) / 10)) };
  return { unit: DEFS.g, values: g.map(roundMetric) };
}

const isMetricUnit = (u: UnitDef) => u.kind === 'metricVol' || u.kind === 'metricWt';

/** "cup" → "cups" over one; abbreviations stay. */
function unitLabel(u: UnitDef, value: number): string {
  if (['cup', 'pint', 'quart', 'gallon'].includes(u.id) && value > 1) return `${u.id}s`;
  return u.id;
}

function fmtValue(v: number, u: UnitDef): string {
  return isMetricUnit(u) ? fmtMetric(v) : formatQty(v);
}

interface ConvertOpts {
  system: UnitSystem;
  /** Grams per cup for this food, when known. */
  density?: number;
}

/**
 * Convert values in `unit` to the chosen system. Undefined when they already
 * suit it (the caller keeps the unit and only rounds when scaling).
 */
function convertMeasure(values: number[], unit: UnitDef, { system, density }: ConvertOpts): Measure | undefined {
  const base = values.map((v) => v * unit.base);
  if (system === 'metric') {
    if (unit.kind === 'spoon') {
      // Spoons stay spoons, up to a quarter cup.
      if (Math.max(...base) < ML_PER_CUP / 4 - 1) return undefined;
      return density ? metricWeight(base.map((ml) => (ml / ML_PER_CUP) * density)) : metricVolume(base);
    }
    if (unit.kind === 'usVol') return density ? metricWeight(base.map((ml) => (ml / ML_PER_CUP) * density)) : metricVolume(base);
    if (unit.kind === 'usWt') return metricWeight(base);
    return undefined;
  }
  if (unit.kind === 'metricVol') return usVolume(base);
  if (unit.kind === 'metricWt') return density ? usVolume(base.map((g) => (g / density) * ML_PER_CUP)) : usWeight(base);
  return undefined;
}

// ---- Rewriting text ----

const num = (s: string) => parseNum(s.replace(/(\d)\s+(?=[½⅓⅔¼¾⅛⅜⅝⅞])/, '$1'));
const Q = String.raw`(?:\d+\s+\d+\/\d+|\d+\s+[½⅓⅔¼¾⅛⅜⅝⅞]|\d+\/\d+|\d*[½⅓⅔¼¾⅛⅜⅝⅞]|\d+(?:\.\d+)?)`;
const UNIT_WORD = String.raw`(?:fl\.?\s?oz\b\.?|fluid\s+ounces?\b|[A-Za-z]+\b\.?)`;
const QTY_RE = new RegExp(String.raw`(^|[^\w/.½⅓⅔¼¾⅛⅜⅝⅞])(${Q})(?:(\s*(?:-|–|to)\s*)(${Q}))?(-)?(\s*)(${UNIT_WORD})?`, 'g');
const ADJ = new Set(['large', 'medium', 'small', 'big', 'whole', 'heaping', 'level', 'scant', 'packed']);

function fmtRange(values: number[], dash: string | undefined, fmt: (v: number) => string): string {
  // A range that rounds to one number ("1½–2" slices → "2–2") is just that number.
  if (values.length > 1 && fmt(values[0]) !== fmt(values[1])) return `${fmt(values[0])}${dash ?? '-'}${fmt(values[1])}`;
  return fmt(values[values.length - 1]);
}

interface RewriteOpts {
  factor: number;
  system: UnitSystem;
  /** The ingredient, for amounts: picks the density and whole counts. */
  food?: string;
  /** Scale and round plain counts ("2 eggs"). Off for step text, which scaleStepText already did. */
  counts: boolean;
  /** Eggs to the nearest half, for bakes: "1½" (beat one and use half), not 2. */
  halfEggs?: boolean;
  /** Bake by weight: grams for weighable foods and every weight (see `weighGrams`). */
  weigh?: boolean;
}

/** Grams for a kitchen scale: to the gram under 100, then 5 g, then 10 g. Never kilograms. */
function roundGrams(v: number): number {
  if (v < 100) return Math.max(1, Math.round(v));
  if (v < 1000) return nearest(v, 5);
  return nearest(v, 10);
}

/**
 * Baking by weight: any weight in grams ("8 oz" → 227 g), and volumes of foods with a steady
 * weight per cup ("1½ cups flour" → 188 g). Spoons only from a tablespoon up: "1 tsp sugar"
 * stays a teaspoon. Liquids and anything else keep their usual units.
 */
function weighGrams(values: number[], unit: UnitDef, density: number | undefined): number[] | undefined {
  const base = values.map((v) => v * unit.base);
  if (unit.kind === 'usWt' || unit.kind === 'metricWt') return base;
  if (!density) return undefined;
  if (unit.kind === 'spoon' && Math.max(...base) < DEFS.tbsp.base * 0.95) return undefined;
  return base.map((ml) => (ml / ML_PER_CUP) * density);
}

/** The single text pass behind displayAmount and step conversion. */
function rewrite(text: string, opts: RewriteOpts): string {
  const { factor, system, food, counts, halfEggs, weigh } = opts;
  // A weight is already given ("2 cups shredded (8 oz)"): don't also turn the cups into grams.
  const hasWeight = /\d\s*(?:oz|ounces?|lbs?|pounds?|g|grams?|kg)\b/i.test(text.replace(/fl\.?\s?oz|fluid\s+ounces?/gi, ''));
  return text.replace(QTY_RE, (m, pre: string, a: string, dash: string | undefined, b: string | undefined, hy: string | undefined, sp: string, word: string | undefined, offset: number, whole: string) => {
    const after = whole.slice(offset + m.length);
    const unit = unitOf(word);
    // Percentages, degrees and sizes in inches are never touched.
    if (!word && /^\s*(?:%|°|º)/.test(after)) return m;
    if (word && /^(?:inch|inches|in|cm|mm|percent|degrees?|f|c)$/i.test(word.replace(/\.$/, ''))) return m;
    const values = b ? [num(a), num(b)] : [num(a)];
    if (values.some((v) => !Number.isFinite(v))) return m;

    // A size, "28-oz can": convert the unit, never scale it.
    if (hy) {
      if (!unit || !word) return m;
      const conv = convertMeasure(values, unit, { system });
      if (!conv) return m;
      return `${pre}${fmtRange(conv.values, dash, (v) => fmtValue(v, conv.unit))}-${conv.unit.id}${word.endsWith('.') ? '.' : ''}`;
    }

    if (unit && word) {
      const scaled = values.map((v) => v * factor);
      const blocked = hasWeight && unit.kind !== 'metricWt' && unit.kind !== 'usWt';
      if (weigh) {
        const dens = blocked ? undefined : food ? densityFor(food, after) : densityAtStart(after, false);
        const grams = weighGrams(scaled, unit, dens);
        if (grams) return `${pre}${fmtRange(grams.map(roundGrams), dash, String)}${sp || ' '}g`;
      }
      const toCups = unit.kind === 'metricWt';
      const density = blocked ? undefined : food ? densityFor(food, after, toCups) : densityAtStart(after, toCups);
      const conv = convertMeasure(scaled, unit, { system, density });
      if (conv) {
        const label = unitLabel(conv.unit, conv.values[conv.values.length - 1]);
        return `${pre}${fmtRange(conv.values, dash, (v) => fmtValue(v, conv.unit))}${sp || ' '}${label}`;
      }
      if (factor === 1) return m;
      const rounded = scaled.map((v) => roundSameUnit(v, unit));
      return `${pre}${fmtRange(rounded, dash, (v) => fmtValue(v, unit))}${sp}${word}`;
    }

    // A count: "2", "2 large", "3–4 slices".
    if (!counts || factor === 1) return m;
    // What's being counted: the unit after the number ("3 slices", "1 large head"), else the food itself.
    const nextWord = word && ADJ.has(word.toLowerCase()) ? after.match(/^\s*([A-Za-z]+)/)?.[1] : word;
    const counted = nextWord && isCountWord(nextWord) ? nextWord : food?.split(' ').pop();
    const isWhole = isWholeWord(counted);
    const half = halfEggs && !!counted && singular(counted.toLowerCase()) === 'egg';
    const rounded = values.map((v) => (half ? Math.max(0.5, nearest(v * factor, 0.5)) : roundCount(v * factor, isWhole)));
    return `${pre}${fmtRange(rounded, dash, formatQty)}${sp}${word ?? ''}`;
  });
}

const MORE_UNITS = new Set(['ounce', 'gram', 'kilogram', 'liter', 'litre', 'milliliter', 'millilitre', 'gallon', 'tortilla', 'fillet']);
// "2 large head" → "2 large heads"; "1 cloves" → "1 clove".
// A count, then maybe a size ("2 (15-oz) cans") or "large", then the unit word.
const PLURAL_RE = /(^|[^\w/.])(\d+(?:\.\d+)?[½⅓⅔¼¾⅛]?|[½⅓⅔¼¾⅛])(\s+(?:\([^()]*\)\s*)?(?:large|medium|small|big|whole)?\s*)([a-z]+)\b/gi;
function fixPlurals(text: string): string {
  return text.replace(PLURAL_RE, (m, pre: string, n: string, mid: string, word: string) => {
    const value = parseNum(n);
    const one = singular(word);
    const known = UNITS.has(one) || ES.has(one) || MORE_UNITS.has(one);
    if (!known) return m;
    if (value > 1 && one === word.toLowerCase()) return `${pre}${n}${mid}${plural(word)}`;
    if (value <= 1 && one !== word.toLowerCase()) return `${pre}${n}${mid}${one}`;
    return m;
  });
}

// "a 28-oz can" at 3x → "3 28-oz cans" (the can size stays).
function scaleArticleCount(text: string, factor: number): string {
  if (factor === 1) return text;
  return text.replace(/\ba (\d+(?:\.\d+)?-[A-Za-z]+\.?) (\w+)/g, (_m, size: string, what: string) => {
    const n = roundCount(factor, true);
    return `${formatQty(n)} ${size} ${n > 1 ? plural(what) : what}`;
  });
}

export interface DisplayOpts {
  /** Bakes: eggs to the nearest half ("1½"), not whole eggs. */
  halfEggs?: boolean;
  /** Bake by weight (your setting, in a bake): grams for flour, sugar, butter, nuts... and every weight. */
  weigh?: boolean;
}

/**
 * The amount to show: scaled by `factor` (servings wanted ÷ recipe servings),
 * in your unit system, rounded to amounts you can measure.
 * "to taste", "a handful" and other amounts without a number come back as is.
 */
export function displayAmount(amount: string, food: string, factor: number, system: UnitSystem, opts: DisplayOpts = {}): string {
  if (!amount || !/\d|[½⅓⅔¼¾⅛⅜⅝⅞]/.test(amount)) return localizeAmount(amount);
  const out = scaleArticleCount(rewrite(amount, { factor, system, food, counts: true, ...opts }), factor);
  return localizeAmount(out === amount ? amount : fixPlurals(out));
}

// ---- Unit words in Spanish ----
// Recipes are stored (and parsed) in English. For a Spanish reader only the
// measure words after a number are shown in Spanish ("2 cups" → "2 tazas",
// "1 tbsp" → "1 cda"); the rest of the amount text stays as written.

/** Singular and plural Spanish words, by the English unit (singular, lower case). */
const ES_UNIT_WORDS: Record<string, [string, string]> = {
  cup: ['taza', 'tazas'],
  c: ['taza', 'tazas'],
  tbsp: ['cda', 'cdas'],
  tbs: ['cda', 'cdas'],
  tablespoon: ['cda', 'cdas'],
  tsp: ['cdita', 'cditas'],
  teaspoon: ['cdita', 'cditas'],
  clove: ['diente', 'dientes'],
  can: ['lata', 'latas'],
  package: ['paquete', 'paquetes'],
  packet: ['sobre', 'sobres'],
  pinch: ['pizca', 'pizcas'],
  dash: ['chorrito', 'chorritos'],
  slice: ['rebanada', 'rebanadas'],
  pint: ['pinta', 'pintas'],
  quart: ['cuarto de galón', 'cuartos de galón'],
  gallon: ['galón', 'galones'],
  handful: ['puñado', 'puñados'],
  bunch: ['manojo', 'manojos'],
  stick: ['barra', 'barras'],
  jar: ['frasco', 'frascos'],
  bag: ['bolsa', 'bolsas'],
  box: ['caja', 'cajas'],
  bottle: ['botella', 'botellas'],
  container: ['envase', 'envases'],
  piece: ['pieza', 'piezas'],
  sprig: ['ramita', 'ramitas'],
  leaf: ['hoja', 'hojas'],
  fillet: ['filete', 'filetes'],
  strip: ['tira', 'tiras'],
  stalk: ['tallo', 'tallos'],
  ounce: ['oz', 'oz'],
  pound: ['lb', 'lb'],
  lbs: ['lb', 'lb'],
  gram: ['g', 'g'],
  kilogram: ['kg', 'kg'],
  liter: ['L', 'L'],
  litre: ['L', 'L'],
  milliliter: ['ml', 'ml'],
  millilitre: ['ml', 'ml'],
  'fl oz': ['oz líq.', 'oz líq.'],
};

const ES_AMOUNT_RE = new RegExp(
  String.raw`(^|[^\w/.½⅓⅔¼¾⅛⅜⅝⅞])(${Q})(?:(\s*(?:-|–|to)\s*)(${Q}))?(\s+)(fl\.?\s?oz\b\.?|[A-Za-z]+\b\.?)`,
  'g',
);

/** "2 cups flour" → "2 tazas flour" for a Spanish reader; English text is returned as is. */
export function localizeAmount(text: string): string {
  if (!text || getLanguage() !== 'es') return text;
  return text
    .replace(ES_AMOUNT_RE, (m, pre: string, a: string, dash: string | undefined, b: string | undefined, sp: string, word: string) => {
      const bare = word.replace(/\.$/, '').toLowerCase();
      const key = /^fl\.?\s?oz$/.test(bare) ? 'fl oz' : own(ES_UNIT_WORDS, bare) ? bare : singular(bare);
      const words = own(ES_UNIT_WORDS, key);
      if (!words) return m;
      const n = num(b ?? a);
      const range = b ? `${a}${dash && /to/.test(dash) ? ' a ' : dash}${b}` : a;
      return `${pre}${range}${sp}${n > 1 ? words[1] : words[0]}`;
    })
    .replace(/\bto taste\b/gi, 'al gusto')
    .replace(/\ba handful\b/gi, 'un puñado')
    .replace(/\ba pinch\b/gi, 'una pizca');
}

// ---- Temperatures ----

/**
 * A temperature: "350°F", "180 °C", "-18°C" (below zero keeps its sign), "350–375°F", "200
 * degrees C", "350F" or "350 F", and an oven's "425 degrees" with no scale (300–550: °F).
 */
const TEMP_RE =
  /(?<![\d.])([-−]?\d{1,3})(?:(\s*(?:-|–|to)\s*)([-−]?\d{1,3}))?(?:\s*[°º]\s*|\s*degrees?\s+)(F|C|Fahrenheit|Celsius)\b|(?<![\d.])(\d{3})\s?(F|C)\b|(?<![\d.])(\d{3})\s*degrees?\b(?!\s*[°º]|\s+(?:F|C|Fahrenheit|Celsius)\b)/gi;
/** "-18" and "−18" (a minus sign) as numbers. */
const degrees = (s: string) => Number(s.replace('−', '-'));

/** Oven temperatures to the nearest 5 °C / 25 °F; food temperatures to the degree. */
export function fToC(f: number): number {
  const c = ((f - 32) * 5) / 9;
  return c >= 100 ? nearest(c, 5) : Math.round(c);
}
export function cToF(c: number): number {
  const f = (c * 9) / 5 + 32;
  return c >= 120 ? nearest(f, 25) : Math.round(f);
}

/** "350°F" → "175°C" (metric), "200°C" → "400°F" (US). Ranges too: "350–375°F". */
export function convertTemperatures(text: string, system: UnitSystem): string {
  if (!text) return text;
  return text.replace(
    TEMP_RE,
    (m, a?: string, dash?: string, b?: string, scale?: string, solo?: string, soloScale?: string, oven?: string) => {
      // An oven with no scale: Fahrenheit if it's hotter than any oven goes in Celsius.
      if (oven && !(+oven >= 300 && +oven <= 550)) return m;
      const from = oven ? 'F' : (scale ?? soloScale ?? '').charAt(0).toUpperCase();
      if ((system === 'metric' && from !== 'F') || (system === 'us' && from !== 'C')) return m;
      const toUnit = system === 'metric' ? fToC : cToF;
      // + 0: -0.4 °F rounds to -0, shown as 0.
      const conv = (t: string) => toUnit(degrees(t)) + 0;
      const unit = system === 'metric' ? '°C' : '°F';
      const one = solo ?? oven;
      if (one) return `${conv(one)}${unit}`;
      return b ? `${conv(a!)}${dash}${conv(b)}${unit}` : `${conv(a!)}${unit}`;
    },
  );
}

// ---- Step text ----

/** Kitchen rounding for numbers scaleStepText multiplies: whole eggs, cup fractions, spoon halves. */
function stepRound(foods: string[]) {
  const wholeFoods = new Set(foods.map((f) => singular(f.toLowerCase().split(' ').pop() ?? '')).filter((f) => WHOLE.has(f)));
  return (n: number, word: string): string => {
    const unit = unitOf(word);
    if (unit) return fmtValue(roundSameUnit(n, unit), unit);
    const w = singular(word.toLowerCase());
    return formatQty(roundCount(n, WHOLE.has(w) || wholeFoods.has(w)));
  };
}

/**
 * A recipe step as shown: food amounts scaled by `factor`, measures and oven
 * temperatures in your unit system. Times, pan sizes and "cut into 4" stay.
 */
export function displayStep(text: string, factor: number, foods: string[], system: UnitSystem, opts: Pick<DisplayOpts, 'weigh'> = {}): string {
  if (!text) return text;
  const scaled = factor === 1 ? text : scaleStepText(text, factor, foods, stepRound(foods));
  const converted = rewrite(convertTemperatures(scaled, system), { factor: 1, system, counts: false, weigh: opts.weigh });
  return converted === scaled ? scaled : fixPlurals(converted);
}

/** Servings wanted ÷ the recipe's servings, the factor every amount is multiplied by. */
export function servingsFactor(wanted: number, recipeServings: number | undefined): number {
  const base = recipeServings && recipeServings > 0 ? recipeServings : 2;
  return wanted > 0 ? wanted / base : 1;
}
