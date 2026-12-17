// Money: rough grocery cost of a recipe, what home cooking saves over takeout,
// and what tossed food cost. Every figure starts from a static table of typical US
// grocery prices; there are no live price lookups. Where you've scanned a receipt,
// your own prices (domain/prices) take over: see "Your prices" below.

import type { InventoryItem, QtyLevel, Recipe, RecipeIngredient, UseAmount } from './types';
import { coreName, matchName, own } from './normalize';
import { classify, type GroupId } from './taxonomy';
import { isBaking, isDessert } from './recipeTypes';
import { monthsAgo, type CookEvent, type LogEvent } from './insights';
import { totalAmount } from './inventory';
import { counts, daysBetween, isoDay, parseSize, sameSize, sameText, type Purchase } from './prices';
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
  const yours = yourFactor(ing.name);
  const p = priceFor(ing.name);
  if (!p) return GROUP_COST[classify(ing.name)] * factor * yours;
  const units = unitsFromAmount(p, ing.amount) ?? p.typical * factor;
  return units * p.price * yours;
}

/** Estimated cost of a whole food item: what you'd pay for a typical pack of it. */
export function itemCost(name: string, ctx?: PriceContext): number {
  const p = priceFor(name);
  return (p ? p.typical * p.price : GROUP_COST[classify(name)]) * yourFactor(name, ctx);
}

/**
 * Rough value of an amount of a food: `count` of it, the last one full, half or a little
 * (as on My food). Foods priced by the piece (eggs, onions) count pieces once there are
 * several, never less than one pack; everything else counts packs. No count: one full pack.
 */
export function amountCost(name: string, count = 1, level: QtyLevel = 'full', ctx?: PriceContext): number {
  const n = Math.max(1, Math.round(count));
  const amount = totalAmount({ count: n, qtyLevel: level });
  const pack = itemCost(name, ctx);
  const p = priceFor(name);
  if (p && p.unit === 'each' && n > 1) return Math.max(pack, p.price * yourFactor(name, ctx) * amount);
  return pack * amount;
}

/**
 * What an item on My food is worth. Off a receipt: what you paid for it, by how much is
 * left. Otherwise your price for that food (the same brand and size first), or the typical one.
 */
export function itemValue(item: Pick<InventoryItem, 'name' | 'count' | 'qtyLevel' | 'brand' | 'size' | 'priceId'>): number {
  const bought = item.priceId ? book.byUid.get(item.priceId) : undefined;
  if (bought) return paidFor(bought, totalAmount(item));
  return amountCost(item.name, item.count, item.qtyLevel, { brand: item.brand, size: item.size });
}

/** What `amount` units of a receipt line cost (bought 3 avocados for $3.90: 2 of them, $2.60). */
const paidFor = (bought: Purchase, amount: number) => (bought.paid / Math.max(1, bought.count)) * amount;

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
 * Rough cost of food marked Tossed, by how much of it was left: what you paid when it
 * came off a receipt, else your price or the typical one. Entries from before the log
 * saved the amount count as one typical pack.
 */
export function wasteCost(log: LogEvent[], today: Date = new Date()): WasteCost {
  const out: WasteCost = { total: 0, month: 0, lastMonth: 0 };
  for (const e of log) {
    if (e.outcome !== 'tossed') continue;
    const cost = tossedCost(e);
    out.total += cost;
    const ago = monthsAgo(e.loggedAt, today);
    if (ago === 0) out.month += cost;
    else if (ago === 1) out.lastMonth += cost;
  }
  return out;
}

/** What one tossed entry cost: what you paid when it came off a receipt (by how much was left), else your price or the typical one. */
export function tossedCost(e: Pick<LogEvent, 'name' | 'count' | 'qtyLevel' | 'priceId'>): number {
  const bought = e.priceId ? book.byUid.get(e.priceId) : undefined;
  return bought
    ? paidFor(bought, totalAmount({ count: e.count ?? bought.count, qtyLevel: e.qtyLevel ?? 'full' }))
    : amountCost(e.name, e.count, e.qtyLevel);
}

/** The "how this is worked out" note shown with money figures. */
export function savingsExplainer(takeoutPerServing = DEFAULT_TAKEOUT): string {
  const how = t('plan.cost.explainer', {
    takeout: formatEstimate(takeoutPerServing),
    quick: formatEstimate(takeoutPerServing * ASSEMBLY_TAKEOUT_SHARE),
    bakery: formatEstimate(takeoutPerServing * BAKERY_TAKEOUT_SHARE),
  });
  return `${how} ${pricesNote()}`;
}

/** "Your receipt prices are used for 12 foods…", or how to get them. */
export function pricesNote(today: Date = new Date()): string {
  const n = pricedFoods(today);
  return n ? t('plan.cost.yourPrices', { count: n }) : t('plan.cost.noPrices');
}

// ---------- Your prices ----------
//
// Each purchase (domain/prices) gives a factor: what you paid over what the typical-price
// table charges for the same amount. Your price for a food is the middle factor of your
// last few purchases of it, and every estimate above multiplies by it: chicken at your
// store at 0.8× typical makes a recipe's chicken 20% cheaper. A factor works whatever
// unit a recipe uses, so a 32 oz tub of yogurt prices half a cup in a recipe.
//
// Matching is strict, by what the food is (matchName): your chicken breast price never
// prices rotisserie chicken. The same brand and size come first (a food added later,
// by barcode or by hand, gets that exact product's price), then the same store, then
// any of your purchases of it.

/** Food groups whose ounces are fluid ounces on a pack (a 32 oz tub of yogurt is 4 cups). */
const LIQUID_GROUPS = new Set<GroupId>(['milk_cream', 'yogurt', 'juice', 'drinks', 'oils', 'sauces', 'condiments', 'dips', 'sweeteners']);

/** How far your price may be from typical before we take it that the pack size was misread. */
export const FACTOR_RANGE = { min: 1 / 3, max: 3 } as const;
/** Foods the table doesn't list are priced by food group, a rough guess: a receipt is the better one, within reason. */
export const GROUP_FACTOR_RANGE = { min: 0.1, max: 10 } as const;
/** Your price for a food: the middle of your last few purchases of it, from the past six months. */
export const RECENT_DAYS = 183;
export const RECENT_PURCHASES = 3;

/**
 * What the typical-price table would charge for what was bought, or undefined when the
 * amount can't be told (a pack with no size, of a food the table prices by the pound).
 * `table` is false for foods priced by food group, by the pack.
 */
export function typicalCostOf(p: Pick<Purchase, 'name' | 'count' | 'size' | 'weightLb'>): { cost: number; table: boolean } | undefined {
  const count = Math.max(1, p.count);
  const entry = priceFor(p.name);
  if (!entry) return { cost: GROUP_COST[classify(p.name)] * count, table: false };
  const { family, base } = UNIT_BASE[entry.unit];
  const size = parseSize(p.size);
  let units: number | undefined;
  if (p.weightLb && family === 'weight') units = (p.weightLb * 16) / base;
  else if (size && size.family === family) {
    // "KS EGGS 24CT" reads as 24 eggs in a "24 ct" pack: the count already counts them.
    units = family === 'count' && count === size.value ? count : (count * size.value) / base;
  } else if (size && size.family === 'weight' && family === 'volume' && LIQUID_GROUPS.has(classify(p.name))) {
    units = (count * size.value * 6) / base;
  } else if (!size && family === 'count' && (count > 1 || !p.weightLb)) {
    // Bananas by the pound with a count of 6: six bananas.
    units = count;
  }
  return units && units > 0 ? { cost: units * entry.price, table: true } : undefined;
}

/** Your price over typical for one purchase; undefined when it can't be compared or looks misread. */
export function purchaseFactor(p: Purchase): number | undefined {
  return priced(p).factor;
}

/** A purchase's factor, and whether it was set against the table or only a food group's rough guess. */
function priced(p: Purchase): PricedPurchase {
  if (!counts(p) || !(p.paid > 0)) return { p };
  const typical = typicalCostOf(p);
  if (!typical || !(typical.cost > 0)) return { p };
  const f = p.paid / typical.cost;
  const range = typical.table ? FACTOR_RANGE : GROUP_FACTOR_RANGE;
  return f >= range.min && f <= range.max ? { p, factor: f, table: typical.table } : { p };
}

interface PricedPurchase {
  p: Purchase;
  factor?: number;
  /** The factor is against the typical-price table, not a food group's rough guess. */
  table?: boolean;
}

export interface PriceBook {
  /** Your purchases in dollars by food (matchName), newest first. */
  foods: Map<string, PricedPurchase[]>;
  byUid: Map<string, Purchase>;
  /** Lookups worked out today, by food, brand, size and store. */
  cache: Map<string, YourPrice | null>;
}

export interface PriceContext {
  brand?: string;
  size?: string;
  store?: string;
}

export interface YourPrice {
  /** Your price over typical. */
  factor: number;
  /** The purchases it comes from, newest first. */
  from: Purchase[];
  /**
   * False when the food isn't in the typical-price table, or a purchase's pack size
   * couldn't be read against it: the factor still scales estimates, but "71% above
   * typical" would be comparing a receipt with a food group's rough guess, so don't say it.
   */
  comparable: boolean;
}

const foodKey = (name: string) => matchName(name) || name.toLowerCase();

export function buildPriceBook(purchases: Purchase[]): PriceBook {
  const foods = new Map<string, PricedPurchase[]>();
  const byUid = new Map<string, Purchase>();
  for (const p of purchases) {
    if (!counts(p)) continue;
    byUid.set(p.uid, p);
    const k = foodKey(p.name);
    const list = foods.get(k) ?? [];
    list.push(priced(p));
    foods.set(k, list);
  }
  for (const list of foods.values()) list.sort((a, b) => b.p.boughtAt.localeCompare(a.p.boughtAt));
  return { foods, byUid, cache: new Map() };
}

const EMPTY_BOOK: PriceBook = { foods: new Map(), byUid: new Map(), cache: new Map() };
/** The prices every estimate uses: the household's purchases, set by the app's data (state.tsx). */
let book: PriceBook = EMPTY_BOOK;

/** Use these purchases for every estimate from now on (an empty list: typical prices only). */
export function setPriceBook(purchases: Purchase[]): void {
  book = purchases.length ? buildPriceBook(purchases) : EMPTY_BOOK;
}

/** A purchase by its id, if it's one of yours in dollars. */
export function purchaseById(uid: string | undefined): Purchase | undefined {
  return uid ? book.byUid.get(uid) : undefined;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Your price for a food, or undefined when you have none from the past six months. */
export function yourPrice(name: string, ctx: PriceContext = {}, today: Date = new Date()): YourPrice | undefined {
  if (!book.foods.size) return undefined;
  const k = foodKey(name);
  const list = book.foods.get(k);
  if (!list) return undefined;
  const day = isoDay(today);
  const cacheKey = [k, ctx.brand ?? '', ctx.size ?? '', ctx.store ?? '', day].join('|');
  const cached = book.cache.get(cacheKey);
  if (cached !== undefined) return cached ?? undefined;
  const recent = list.filter((x) => x.factor !== undefined && daysBetween(x.p.boughtAt, day) <= RECENT_DAYS);
  const tiers = [
    ctx.brand ? recent.filter((x) => sameText(x.p.brand, ctx.brand) && (!ctx.size || sameSize(x.p.size, ctx.size))) : [],
    ctx.store ? recent.filter((x) => sameText(x.p.store, ctx.store)) : [],
    recent,
  ];
  const last = (tiers.find((tier) => tier.length) ?? []).slice(0, RECENT_PURCHASES);
  const out = last.length
    ? { factor: median(last.map((x) => x.factor!)), from: last.map((x) => x.p), comparable: last.every((x) => x.table) }
    : undefined;
  book.cache.set(cacheKey, out ?? null);
  return out;
}

/** Your price over typical for a food; 1 when you have none. */
export function yourFactor(name: string, ctx?: PriceContext, today?: Date): number {
  return yourPrice(name, ctx, today)?.factor ?? 1;
}

/** How many foods have a price of yours behind them. */
export function pricedFoods(today: Date = new Date()): number {
  let n = 0;
  for (const k of book.foods.keys()) if (yourPrice(k, {}, today)) n += 1;
  return n;
}
