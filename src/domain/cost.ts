// Money: rough grocery cost of a recipe, what home cooking saves over takeout,
// and what tossed food cost. Every figure here is an estimate from a static
// table of typical US grocery prices; there are no live price lookups.

import type { QtyLevel, Recipe, RecipeIngredient, UseAmount } from './types';
import { coreName, own } from './normalize';
import { classify, type GroupId } from './taxonomy';
import { isBaking, isDessert } from './recipeTypes';
import { monthsAgo, type CookEvent, type LogEvent } from './insights';
import { totalAmount } from './inventory';
import { t } from '../i18n';

type Unit = 'lb' | 'oz' | 'cup' | 'tbsp' | 'tsp' | 'each';

interface Price {
  /** Dollars per one `unit`. */
  price: number;
  unit: Unit;
  /** How many units a recipe uses when it says "all" and gives no amount we can read. */
  typical: number;
  /** Words that count whole units of this food: "2 slices" of bread, "3 cloves" of garlic. */
  countWords?: string[];
}

const P = (price: number, unit: Unit, typical: number, countWords?: string[]): Price => ({ price, unit, typical, countWords });

/**
 * Rough US grocery prices (store brand, mid-range supermarket), per typical unit.
 * Keys are core names (see normalize.ts): singular, lowercase, no descriptors.
 */
export const PRICES: Record<string, Price> = {
  // Meat, poultry, seafood
  chicken: P(4, 'lb', 1.5, ['breast', 'thigh']),
  'chicken breast': P(4.5, 'lb', 1.5),
  'chicken thigh': P(3.5, 'lb', 1.5),
  'chicken sausage': P(6, 'lb', 0.75, ['link']),
  'ground beef': P(6, 'lb', 1),
  beef: P(8, 'lb', 1),
  steak: P(12, 'lb', 1),
  pork: P(4.5, 'lb', 1.5),
  'pork chop': P(5, 'lb', 1.5),
  bacon: P(7, 'lb', 0.5, ['slice', 'strip']),
  sausage: P(5, 'lb', 1, ['link']),
  'ground turkey': P(5, 'lb', 1),
  turkey: P(10, 'lb', 0.25, ['slice']),
  ham: P(7, 'lb', 0.25, ['slice']),
  salmon: P(11, 'lb', 0.75, ['fillet']),
  'canned salmon': P(0.3, 'oz', 6, ['can']),
  shrimp: P(10, 'lb', 1),
  tuna: P(1.5, 'each', 1, ['can']),
  tofu: P(2.5, 'each', 1, ['block', 'package']),
  egg: P(0.25, 'each', 4),

  // Dairy
  milk: P(0.25, 'cup', 1),
  cream: P(1.4, 'cup', 0.5),
  'heavy cream': P(1.4, 'cup', 0.5),
  'whipping cream': P(1.4, 'cup', 0.5),
  butter: P(0.12, 'tbsp', 2),
  cheese: P(6, 'lb', 0.25),
  cheddar: P(6, 'lb', 0.25),
  'cheddar cheese': P(6, 'lb', 0.25),
  mozzarella: P(6, 'lb', 0.5),
  parmesan: P(14, 'lb', 0.12),
  feta: P(8, 'lb', 0.25),
  'cream cheese': P(0.35, 'oz', 4),
  // Not cream: "vanilla ice cream" and "whipped cream" would otherwise price as heavy cream.
  'ice cream': P(0.75, 'cup', 3),
  'whipped cream': P(0.7, 'cup', 1),
  'sour cream': P(0.08, 'tbsp', 4),
  yogurt: P(1.2, 'cup', 1),

  // Produce
  onion: P(1, 'each', 1),
  'green onion': P(1, 'each', 1, ['bunch']),
  garlic: P(0.15, 'each', 3, ['clove']),
  shallot: P(0.6, 'each', 1),
  potato: P(1.2, 'lb', 1.5),
  'sweet potato': P(1.3, 'lb', 1.5),
  carrot: P(0.3, 'each', 2),
  celery: P(0.3, 'each', 2, ['stalk', 'rib']),
  'bell pepper': P(1.3, 'each', 1),
  tomato: P(0.9, 'each', 2),
  broccoli: P(2.5, 'each', 1, ['head']),
  cauliflower: P(3.5, 'each', 1, ['head']),
  spinach: P(3.5, 'each', 1, ['bag']),
  lettuce: P(2.5, 'each', 1, ['head']),
  arugula: P(4, 'each', 1, ['bag']),
  kale: P(3, 'each', 1, ['bunch', 'bag']),
  cabbage: P(2.5, 'each', 1, ['head']),
  cucumber: P(1, 'each', 1),
  zucchini: P(1, 'each', 2),
  mushroom: P(0.35, 'oz', 8),
  avocado: P(1.3, 'each', 1),
  lemon: P(0.7, 'each', 1),
  lime: P(0.4, 'each', 1),
  ginger: P(0.5, 'each', 1),
  cilantro: P(1, 'each', 1, ['bunch']),
  basil: P(2.5, 'each', 1, ['bunch', 'package']),
  banana: P(0.3, 'each', 1),
  apple: P(0.9, 'each', 1),
  berry: P(4, 'each', 1, ['pint', 'container']),
  corn: P(0.6, 'each', 2, ['ear']),
  pea: P(0.15, 'oz', 8),
  'green bean': P(2.5, 'lb', 1),

  // Pantry
  rice: P(0.6, 'cup', 1.5),
  pasta: P(1.8, 'lb', 1),
  noodle: P(2.5, 'lb', 0.5),
  quinoa: P(1.2, 'cup', 1),
  bread: P(0.25, 'each', 2, ['slice']),
  tortilla: P(0.3, 'each', 4),
  'black bean': P(1.2, 'each', 1, ['can']),
  chickpea: P(1.2, 'each', 1, ['can']),
  'black-eyed pea': P(1.2, 'each', 1, ['can']),
  lentil: P(2, 'lb', 0.5),
  'tomato sauce': P(1.5, 'each', 1, ['can', 'jar']),
  'tomato paste': P(1, 'each', 1, ['can']),
  'chicken broth': P(3, 'each', 1, ['carton']),
  'chicken stock': P(3, 'each', 1, ['carton']),
  'coconut milk': P(2.5, 'each', 1, ['can']),
  salsa: P(0.11, 'tbsp', 4),
  'peanut butter': P(0.12, 'tbsp', 2),
  'almond butter': P(0.35, 'tbsp', 2),
  'cashew butter': P(0.4, 'tbsp', 2),
  honey: P(0.25, 'tbsp', 1),
  'soy sauce': P(0.1, 'tbsp', 2),
  'olive oil': P(0.2, 'tbsp', 2),
  mayo: P(0.12, 'tbsp', 1),
  dressing: P(0.2, 'tbsp', 2),
  granola: P(1.6, 'cup', 0.25),
  hummus: P(4, 'each', 0.5, ['container', 'tub']),
  // A pinch of salt or a cup of water isn't a grocery cost; without these, salt fell to
  // "other" and cost $0.70 a recipe.
  salt: P(0.01, 'tsp', 1),
  water: P(0, 'cup', 1),

  // Baking. Store-brand shelf prices, late 2026: a 5 lb bag of flour about $3 (18 cups),
  // 4 lb of sugar about $3 (9 cups), a 12 oz bag of chocolate chips about $3.90 (2 cups),
  // an 8 oz can of cocoa about $6.25 (43 tbsp), 2 oz of pure vanilla about $5.40 (12 tsp).
  flour: P(0.18, 'cup', 2),
  'almond flour': P(2.25, 'cup', 1),
  'chickpea flour': P(1, 'cup', 1),
  sugar: P(0.35, 'cup', 1),
  'brown sugar': P(0.55, 'cup', 1),
  'powdered sugar': P(0.35, 'cup', 1),
  'chocolate chip': P(2, 'cup', 1),
  chocolate: P(0.85, 'oz', 4, ['bar', 'square']),
  'cocoa powder': P(0.15, 'tbsp', 4),
  cocoa: P(0.15, 'tbsp', 4),
  'vanilla extract': P(0.45, 'tsp', 1),
  yeast: P(0.6, 'each', 1, ['packet', 'envelope', 'package']),
  'nutritional yeast': P(0.25, 'tbsp', 2),
  'sweetened condensed milk': P(2.5, 'each', 1, ['can']),
  'condensed milk': P(2.5, 'each', 1, ['can']),
  'evaporated milk': P(1.5, 'each', 1, ['can']),
  oat: P(0.35, 'cup', 1),
  pecan: P(3, 'cup', 1),
  walnut: P(1.75, 'cup', 1),
  coconut: P(1.1, 'cup', 1),
  'maple syrup': P(0.3, 'tbsp', 2),
  'graham cracker crumb': P(0.9, 'cup', 1.5),
  'graham cracker': P(0.13, 'each', 9, ['sheet', 'cracker']),
  'pudding mix': P(1.3, 'each', 1, ['box', 'package']),
  'vanilla wafer': P(3, 'each', 1, ['box']),
};

/**
 * When a food isn't in the table: what using "all" of a typical amount costs, by food group.
 * Groups come from taxonomy.ts.
 */
export const GROUP_COST: Record<GroupId, number> = {
  poultry: 6, beef_pork: 8, sausages: 5, seafood: 9, deli: 3,
  milk_cream: 1, yogurt: 1.5, cheese: 2, butter: 0.6, eggs: 1.5,
  leafy: 3, veg: 2, alliums: 1, herbs: 1.5,
  berries: 4, citrus: 0.6, fruit: 1.2,
  bread: 1, tortillas: 1.2, pastries: 3,
  grains: 1, canned: 1.5, baking: 0.4, breakfast: 1,
  nuts: 2,
  spices: 0.3, blends: 0.4, extracts: 0.5,
  condiments: 0.5, hot_sauce: 0.3, sauces: 2, oils: 0.4, sweeteners: 0.3,
  nut_butters: 0.5, dips: 1.5, jams: 0.5,
  chips: 2, popcorn: 1, bars: 2,
  dumplings: 4, frozen_meals: 5, frozen_sides: 3,
  ice_cream: 4, chocolate: 2,
  juice: 3, drinks: 2,
  // A pour of a spirit or liqueur, a cup of wine, a can of beer, two dashes of bitters.
  spirits: 2, liqueurs: 1.2, aperitifs: 0.6, wine: 3, beer: 2, bitters: 0.1,
  kids: 2,
  leftovers: 0,
  other: 2,
};

/** Share of a typical amount used for each `use` level when no amount is given. */
const USE_FACTOR: Record<UseAmount, number> = { all: 1, half: 0.5, some: 0.35 };

/** Oil, salt and spices that recipes don't list. Added once per cooked recipe. */
export const PANTRY_EXTRAS = 0.5;

/** A takeout meal, per serving, when the user hasn't set their own. */
export const DEFAULT_TAKEOUT = 15;

/** Quick no-recipe meals (a sandwich, a yogurt bowl) compare against a cheaper takeout meal. */
export const ASSEMBLY_TAKEOUT_SHARE = 0.6;

/**
 * A dessert or bake compares against buying it at a bakery or café (a cookie, a slice of
 * cake, a muffin), not against a takeout dinner: about $5 a serving at the default $15.
 */
export const BAKERY_TAKEOUT_SHARE = 0.35;

/** A logged meal whose recipe can't be found any more: a typical home-cooked serving. */
export const UNKNOWN_HOME_COST = 4;

// ---------- Amounts ----------

type Family = 'weight' | 'volume' | 'count';

/** Base units: ounces for weight, teaspoons for volume, 1 for counts. */
const UNIT_BASE: Record<Unit, { family: Family; base: number }> = {
  lb: { family: 'weight', base: 16 },
  oz: { family: 'weight', base: 1 },
  cup: { family: 'volume', base: 48 },
  tbsp: { family: 'volume', base: 3 },
  tsp: { family: 'volume', base: 1 },
  each: { family: 'count', base: 1 },
};

const MEASURE_WORDS: Record<string, Unit> = {
  lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  oz: 'oz', ounce: 'oz', ounces: 'oz',
  cup: 'cup', cups: 'cup',
  tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
};
const SIZE_WORDS = new Set(['large', 'medium', 'small', 'big', 'whole']);

const UNICODE: Record<string, number> = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };

function parseNumber(s: string): number {
  const t = s.trim();
  const mixed = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return +mixed[1] + +mixed[2] / +mixed[3];
  const frac = t.match(/^(\d+)\/(\d+)$/);
  if (frac) return +frac[1] / +frac[2];
  const uni = t.match(/^(\d*)([½⅓⅔¼¾⅛])$/);
  if (uni) return (uni[1] ? +uni[1] : 0) + UNICODE[uni[2]];
  return parseFloat(t);
}

const NUM = String.raw`\d+\s+\d+\/\d+|\d+\/\d+|\d*[½⅓⅔¼¾⅛]|\d+(?:\.\d+)?`;
// A quantity (or a range like "3–4"), then the next word, skipping a size word before it.
const PAIR = new RegExp(`(${NUM})(?:\\s*[–-]\\s*(${NUM}))?(?:\\s*-?\\s*(?:(?:${[...SIZE_WORDS].join('|')})\\s+)?([a-z]+))?`, 'gi');

export interface Quantity {
  family: Family;
  /** In base units: ounces, teaspoons, or a count. */
  value: number;
  /** For counts: the word after the number ("slices"), if any. */
  noun?: string;
  /** Added to the quantity before it: "1 cup plus 2 tbsp", "2 tbsp (crust) + 1¼ cups (filling)". */
  plus?: boolean;
}

// A count of packs and the size of one: "4 (8-oz) packages", "2 (15 oz) cans",
// "4 chops (about 8 oz each)". A size straight after the count is one pack's unless it says
// "about" or the brackets go on: "8 (about 3 lb)" is a total, left to PAIR. After a word
// ("2 fillets (about 12 oz)") it's a total unless it says "each".
const PACK = new RegExp(`(${NUM})((?:\\s+[a-z][a-z-]*)*?)\\s*\\(\\s*(about\\s+)?(${NUM})\\s*-?\\s*(lbs?|pounds?|oz|ounces?)\\b(\\s+each)?([^)]*)\\)`, 'gi');

/** Every quantity in an amount: "2 fillets (about 12 oz)" → 2 fillets, 12 oz. */
export function parseQuantities(amount: string): Quantity[] {
  const out: Quantity[] = [];
  const rest = amount.toLowerCase().replace(PACK, (all: string, n: string, between: string, about?: string, size?: string, unit?: string, each?: string, tail?: string) => {
    const words = between.trim().split(/\s+/).filter(Boolean);
    if (words.some((w) => own(MEASURE_WORDS, w))) return all;
    if (words.length ? !each : !each && (about || tail?.trim())) return all;
    const count = parseNumber(n);
    const one = parseNumber(size ?? '');
    const measure = own(MEASURE_WORDS, unit ?? '');
    if (!(count > 0 && one > 0) || !measure) return all;
    out.push({ family: 'weight', value: count * one * UNIT_BASE[measure].base });
    out.push({ family: 'count', value: count, noun: words.find((w) => !SIZE_WORDS.has(w)) });
    return ' ';
  });
  let last = 0;
  for (const m of rest.matchAll(PAIR)) {
    const lo = parseNumber(m[1]);
    const hi = m[2] ? parseNumber(m[2]) : lo;
    const n = (lo + hi) / 2;
    if (!(n > 0)) continue;
    // "+" or "plus" since the last quantity, outside brackets: "(plus ¼ cup for dusting)" is an extra.
    const gap = rest.slice(last, m.index);
    const depth = (rest.slice(0, m.index).match(/\(/g)?.length ?? 0) - (rest.slice(0, m.index).match(/\)/g)?.length ?? 0);
    const plus = last > 0 && depth === 0 && /\+|\bplus\b/.test(gap) ? true : undefined;
    last = m.index + m[0].length;
    const word = m[3] && !SIZE_WORDS.has(m[3]) ? m[3] : undefined;
    const unit = word ? own(MEASURE_WORDS, word) : undefined;
    if (unit) out.push({ family: UNIT_BASE[unit].family, value: n * UNIT_BASE[unit].base, plus });
    else out.push({ family: 'count', value: n, noun: word, plus });
  }
  return out;
}

// ---------- Prices ----------

/** Table entry for a food name: exact core name, then shorter endings ("baby bella mushroom" → "mushroom"). */
export function priceFor(name: string): Price | undefined {
  const words = coreName(name).split(' ');
  for (let i = 0; i < words.length; i++) {
    const hit = own(PRICES, words.slice(i).join(' '));
    if (hit) return hit;
  }
  return undefined;
}

/** How many of the entry's units an amount means, when the amount is in a unit we can convert. */
function unitsFromAmount(p: Price, amount: string | undefined): number | undefined {
  if (!amount) return undefined;
  const { family, base } = UNIT_BASE[p.unit];
  let total: number | undefined;
  for (const q of parseQuantities(amount)) {
    if (q.family !== family) continue;
    if (family === 'count' && q.noun && !p.countWords?.some((w) => q.noun!.startsWith(w))) continue;
    if (total === undefined) total = q.value;
    else if (q.plus) total += q.value;
    else break;
  }
  return total === undefined ? undefined : total / base;
}

/** Estimated cost of one recipe ingredient, for the recipe's stated servings. */
export function ingredientCost(ing: Pick<RecipeIngredient, 'name' | 'use' | 'amount'>): number {
  const factor = USE_FACTOR[ing.use] ?? 1;
  const p = priceFor(ing.name);
  if (!p) return GROUP_COST[classify(ing.name)] * factor;
  const units = unitsFromAmount(p, ing.amount) ?? p.typical * factor;
  return units * p.price;
}

/** Estimated cost of a whole food item: what you paid for a typical pack of it. */
export function itemCost(name: string): number {
  const p = priceFor(name);
  return p ? p.typical * p.price : GROUP_COST[classify(name)];
}

/**
 * Rough value of an amount of a food: `count` of it, the last one full, half or a little
 * (as on My food). Foods priced by the piece (eggs, onions) count pieces once there are
 * several, never less than one pack; everything else counts packs. No count: one full pack.
 */
export function amountCost(name: string, count = 1, level: QtyLevel = 'full'): number {
  const n = Math.max(1, Math.round(count));
  const amount = totalAmount({ count: n, qtyLevel: level });
  const pack = itemCost(name);
  const p = priceFor(name);
  if (p && p.unit === 'each' && n > 1) return Math.max(pack, p.price * amount);
  return pack * amount;
}

const roundTo = (n: number, step: number) => Number((Math.round(n / step + 1e-9) * step).toFixed(2));

/** Estimated grocery cost of the whole recipe. Optional ingredients aren't counted. */
export function recipeCost(recipe: Pick<Recipe, 'ingredients' | 'kind'>): number {
  const sum = recipe.ingredients.filter((i) => !i.optional).reduce((s, i) => s + ingredientCost(i), 0);
  return sum + (recipe.kind === 'recipe' ? PANTRY_EXTRAS : 0);
}

/** Estimated cost per serving, to the nearest 10 cents. */
export function costPerServing(recipe: Pick<Recipe, 'ingredients' | 'kind' | 'servings'>): number {
  const servings = recipe.servings && recipe.servings > 0 ? recipe.servings : 2;
  return Math.max(0.1, roundTo(recipeCost(recipe) / servings, 0.1));
}

// ---------- Formatting ----------

/** "≈$2.40" with cents, or "≈$38" / "≈$1,240" without. */
export function formatEstimate(n: number, cents = false): string {
  const v = cents ? roundTo(n, 0.1).toFixed(2) : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `≈$${v}`;
}

/** "≈$2.40 a serving" for recipe cards; empty for a recipe with no ingredients yet. */
export function costLabel(recipe: Pick<Recipe, 'ingredients' | 'kind' | 'servings'>): string {
  if (!recipe.ingredients.length) return '';
  return t('plan.cost.label', { cost: formatEstimate(costPerServing(recipe), true) });
}

// ---------- Savings vs takeout ----------

export interface MealSaving {
  home: number;
  takeout: number;
  saved: number;
  /** The copycat's restaurant, when the takeout price comes from it. */
  restaurant?: string;
}

/**
 * One serving made at home vs. buying it. Copycats use their own savings figure
 * (copycat.savingsPerServing), so the restaurant price is home cost + that.
 */
export function mealSaving(recipe: Recipe | undefined, takeoutPerServing = DEFAULT_TAKEOUT): MealSaving {
  if (!recipe) {
    const saved = Math.max(0, takeoutPerServing - UNKNOWN_HOME_COST);
    return { home: UNKNOWN_HOME_COST, takeout: takeoutPerServing, saved };
  }
  const home = costPerServing(recipe);
  if (recipe.copycat && recipe.copycat.savingsPerServing > 0) {
    const saved = recipe.copycat.savingsPerServing;
    return { home, takeout: home + saved, saved, restaurant: recipe.copycat.restaurant };
  }
  const share = isDessert(recipe) || isBaking(recipe) ? BAKERY_TAKEOUT_SHARE : recipe.kind === 'assembly' ? ASSEMBLY_TAKEOUT_SHARE : 1;
  const takeout = takeoutPerServing * share;
  return { home, takeout, saved: Math.max(0, takeout - home) };
}

export interface SavingsTotal {
  saved: number;
  meals: number;
}

export interface MoneySaved {
  month: SavingsTotal;
  allTime: SavingsTotal;
}

/**
 * Money saved by meals logged with "I made this". One serving per logged meal,
 * the same way Today's nutrition counts them. "This month" is the calendar month, local time.
 */
export function moneySaved(args: {
  cooks: CookEvent[];
  findRecipe: (id: string) => Recipe | undefined;
  takeoutPerServing?: number;
  today?: Date;
}): MoneySaved {
  const today = args.today ?? new Date();
  const month: SavingsTotal = { saved: 0, meals: 0 };
  const allTime: SavingsTotal = { saved: 0, meals: 0 };
  const cache = new Map<string, number>();
  for (const c of args.cooks) {
    let saved = cache.get(c.recipeId);
    if (saved === undefined) {
      saved = mealSaving(args.findRecipe(c.recipeId), args.takeoutPerServing).saved;
      cache.set(c.recipeId, saved);
    }
    allTime.saved += saved;
    allTime.meals += 1;
    const d = new Date(c.cookedAt);
    if (d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth()) {
      month.saved += saved;
      month.meals += 1;
    }
  }
  return { month, allTime };
}

// ---------- Waste ----------

export interface WasteCost {
  total: number;
  /** This calendar month and the one before, local time (the same months as Money saved). */
  month: number;
  lastMonth: number;
}

/**
 * Rough cost of food marked Tossed, by how much of it was left. Entries from before
 * the log saved the amount count as one typical pack.
 */
export function wasteCost(log: LogEvent[], today: Date = new Date()): WasteCost {
  const out: WasteCost = { total: 0, month: 0, lastMonth: 0 };
  for (const e of log) {
    if (e.outcome !== 'tossed') continue;
    const cost = amountCost(e.name, e.count, e.qtyLevel);
    out.total += cost;
    const ago = monthsAgo(e.loggedAt, today);
    if (ago === 0) out.month += cost;
    else if (ago === 1) out.lastMonth += cost;
  }
  return out;
}

/** The "how this is worked out" note shown with money figures. */
export function savingsExplainer(takeoutPerServing = DEFAULT_TAKEOUT): string {
  return t('plan.cost.explainer', {
    takeout: formatEstimate(takeoutPerServing),
    quick: formatEstimate(takeoutPerServing * ASSEMBLY_TAKEOUT_SHARE),
    bakery: formatEstimate(takeoutPerServing * BAKERY_TAKEOUT_SHARE),
  });
}
