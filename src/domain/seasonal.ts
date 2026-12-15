// Seasonal picks: what's in season this month (US, temperate Northern Hemisphere),
// which recipes use it, and a lean toward seasonal comfort food: soups and stews
// in winter, grilling and salads in summer, fall baking from September and
// holiday baking from late November.
// Static and offline: no AI calls, no network. Every function takes the date so
// tests (and the app) can ask about any day.

import type { InventoryItem, Recipe } from './types';
import { coreName, ingredientMatches } from './normalize';
import { countedIngredients, isStaple } from './matcher';
import { entryFor, type Collection } from './collections';
import { violatesAllergies } from './taste';
import { isBaking, isDessert } from './recipeTypes';
import { getLanguage, t, type TKey } from '../i18n';

/** 1 = January … 12 = December. */
export type Month = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

const range = (from: number, to: number): Month[] => {
  const out: Month[] = [];
  for (let m = from; ; m = (m % 12) + 1) {
    out.push(m as Month);
    if (m === to) return out;
  }
};

/**
 * Produce at its peak (or fresh from storage) by month, for most of the US.
 * Names are matched with the app's ingredient normalization, so "leek" covers
 * "leeks" and "butternut squash" covers "1 small butternut squash".
 * Plain "squash" is left out on purpose: it could be summer or winter squash.
 */
export const PRODUCE_BY_MONTH: Readonly<Record<string, readonly Month[]>> = {
  // Fruit
  apple: range(8, 1),
  pear: range(8, 1),
  cranberry: range(10, 12),
  pomegranate: range(10, 1),
  persimmon: range(10, 12),
  grapefruit: range(11, 4),
  orange: range(11, 4),
  lemon: range(11, 5),
  clementine: range(11, 2),
  mandarin: range(11, 2),
  tangerine: range(11, 2),
  kiwi: range(11, 3),
  rhubarb: range(4, 6),
  strawberry: range(4, 7),
  apricot: range(5, 7),
  cherry: range(6, 7),
  blueberry: range(6, 8),
  raspberry: range(6, 9),
  blackberry: range(6, 8),
  peach: range(6, 9),
  nectarine: range(6, 8),
  plum: range(7, 9),
  watermelon: range(6, 9),
  cantaloupe: range(6, 9),
  melon: range(6, 9),
  fig: range(7, 9),
  grape: range(8, 10),
  lime: range(5, 10),
  // Winter squash and roots
  'butternut squash': range(9, 2),
  'acorn squash': range(9, 1),
  'spaghetti squash': range(9, 1),
  'delicata squash': range(9, 12),
  pumpkin: range(9, 12),
  'sweet potato': range(9, 2),
  potato: range(8, 2),
  carrot: range(7, 1),
  parsnip: range(10, 3),
  turnip: range(10, 2),
  rutabaga: range(10, 2),
  beet: range(6, 12),
  celeriac: range(10, 2),
  'celery root': range(10, 2),
  leek: range(9, 3),
  onion: range(7, 10),
  garlic: range(7, 9),
  fennel: range(10, 3),
  // Cool-weather greens and brassicas
  kale: range(9, 3),
  'collard greens': range(10, 3),
  cabbage: range(9, 3),
  'brussels sprouts': range(9, 2),
  cauliflower: range(9, 12),
  broccoli: [5, 6, 9, 10, 11, 12],
  spinach: [3, 4, 5, 9, 10, 11],
  chard: range(6, 11),
  lettuce: [4, 5, 6, 9, 10],
  arugula: [4, 5, 9, 10],
  radish: [3, 4, 5, 6, 9, 10],
  // Spring
  asparagus: range(3, 6),
  pea: range(4, 6),
  artichoke: [3, 4, 5, 10],
  // Summer
  tomato: range(6, 9),
  corn: range(6, 9),
  cucumber: range(6, 9),
  zucchini: range(6, 9),
  'summer squash': range(6, 9),
  eggplant: range(7, 9),
  'bell pepper': range(7, 10),
  jalapeno: range(7, 10),
  'green bean': range(6, 9),
  okra: range(7, 9),
  basil: range(6, 9),
  // Fall nuts for holiday baking
  pecan: range(10, 12),
  chestnut: range(10, 12),
};

export function monthOf(date: Date): Month {
  return (date.getMonth() + 1) as Month;
}

/** Produce in season on this date, A–Z. */
export function inSeasonProduce(date: Date): string[] {
  const m = monthOf(date);
  return Object.keys(PRODUCE_BY_MONTH)
    .filter((p) => PRODUCE_BY_MONTH[p].includes(m))
    .sort();
}

// Matching every ingredient against every produce name is the slow part on a big
// bank, so remember each ingredient's answer per month.
const cache = new Map<Month, Map<string, string | null>>();

/** The in-season produce this ingredient is, or undefined. "Leeks" → "leek" in December. */
export function inSeasonMatch(ingredient: string, date: Date): string | undefined {
  const m = monthOf(date);
  let byName = cache.get(m);
  if (!byName) {
    byName = new Map();
    cache.set(m, byName);
  }
  const key = ingredient.toLowerCase().trim();
  if (!byName.has(key)) {
    // "lemon juice" and "orange zest" are the fruit; "spaghetti" is not spaghetti squash,
    // so the ingredient's last word has to be the produce's last word too.
    const core = coreName(key).replace(/ (juice|zest)$/, '');
    const head = core.split(' ').pop();
    const hit = inSeasonProduce(date).find((p) => coreName(p).split(' ').pop() === head && ingredientMatches(p, core));
    byName.set(key, hit ?? null);
  }
  return byName.get(key) ?? undefined;
}

export function isInSeasonIngredient(ingredient: string, date: Date): boolean {
  return inSeasonMatch(ingredient, date) !== undefined;
}

export type SeasonalTheme = 'holiday-baking' | 'fall-baking' | 'winter-comfort' | 'summer-grill';

export const THEME_LABEL: Record<SeasonalTheme, string> = {
  'holiday-baking': 'Holiday baking',
  'fall-baking': 'Fall baking',
  'winter-comfort': 'Soup & stew weather',
  'summer-grill': 'Grilling & salad season',
};

const THEME_KEY: Record<SeasonalTheme, TKey> = {
  'holiday-baking': 'tonight.seasonal.holidayBaking',
  'fall-baking': 'tonight.seasonal.fallBaking',
  'winter-comfort': 'tonight.seasonal.winterComfort',
  'summer-grill': 'tonight.seasonal.summerGrill',
};

/** The theme's name in the app's language. */
export function themeLabel(theme: SeasonalTheme): string {
  return t(THEME_KEY[theme]);
}

/** A produce name (a PRODUCE_BY_MONTH key) in the app's language: "leek" → "poro". */
export function produceLabel(produce: string): string {
  if (getLanguage() === 'en') return produce;
  const key = `tonight.produce.${produce.replace(/ (\w)/g, (_, c: string) => c.toUpperCase())}` as TKey;
  const label = t(key);
  return label === key ? produce : label;
}

/** Late November (from the 20th) through December is holiday-baking time. */
export function isHolidayBaking(date: Date): boolean {
  const m = monthOf(date);
  return m === 12 || (m === 11 && date.getDate() >= 20);
}

/** September to November 19th: apple, pear and pumpkin baking, until holiday baking takes over. */
export function isFallBaking(date: Date): boolean {
  const m = monthOf(date);
  return m >= 9 && m <= 11 && !isHolidayBaking(date);
}

/** The comfort themes for this date, strongest first. Spring has none. */
export function themesFor(date: Date): SeasonalTheme[] {
  const m = monthOf(date);
  const out: SeasonalTheme[] = [];
  if (isHolidayBaking(date)) out.push('holiday-baking');
  if (isFallBaking(date)) out.push('fall-baking');
  if (m === 11 || m === 12 || m === 1 || m === 2) out.push('winter-comfort');
  if (m >= 6 && m <= 8) out.push('summer-grill');
  return out;
}

// Baking themes use the app's own dessert and bake tests (domain/recipeTypes), so
// "Chicken pot pie", crab cakes and potato cakes stay dinners.
const HOLIDAY_SWEETS = /\b(gingerbread|biscotti|shortbread|fruitcake|panettone|stollen|yule log|rugelach|snickerdoodles?|fudge|toffee|brittle|peppermint|truffles|eggnog|candy canes?)\b/;
const FALL_SWEETS = /\b(pumpkin|apples?|pears?|cider|pecans?|sweet potato|maple|cranberr(y|ies))\b/;

const hasAnyTag = (tags: string[], ...want: string[]) => tags.some((t) => want.includes(t));

/** Does the recipe fit the theme? `title` is lowercase, `tags` lowercase. */
const THEME_TEST: Record<SeasonalTheme, (r: Recipe, title: string, tags: string[]) => boolean> = {
  // Anything baked, plus the no-bake holiday sweets (fudge, toffee, truffles).
  'holiday-baking': (r, title, tags) => isBaking(r) || (isDessert(r) && (HOLIDAY_SWEETS.test(title) || hasAnyTag(tags, 'holiday', 'christmas'))),
  // Anything baked, plus apple, pear and pumpkin desserts that aren't baked (pumpkin mousse, caramel apple dip).
  'fall-baking': (r, title) => isBaking(r) || (isDessert(r) && FALL_SWEETS.test(title)),
  'winter-comfort': (_r, title, tags) =>
    /\b(soups?|stews?|chili|chowder|bisque|braised?|pot roast|casserole|pot pie|ramen|pho|gumbo|goulash|gratin|minestrone)\b/.test(title) ||
    hasAnyTag(tags, 'soup', 'stew', 'braise', 'casserole'),
  'summer-grill': (_r, title, tags) =>
    /\b(grill(ed)?|bbq|barbecue|kebabs?|skewers?|salads?|gazpacho|burgers?|ceviche|caprese)\b/.test(title) ||
    hasAnyTag(tags, 'grill', 'grilling', 'bbq', 'salad'),
};

/** The first of today's themes this recipe fits, from its title and tags. */
export function themeMatch(recipe: Recipe, date: Date): SeasonalTheme | undefined {
  const title = recipe.title.toLowerCase();
  const tags = recipe.tags.map((t) => t.toLowerCase());
  return themesFor(date).find((th) => THEME_TEST[th](recipe, title, tags));
}

export interface SeasonalInfo {
  /** In-season produce the recipe needs (not optional), as the recipe names it. */
  produce: string[];
  /** In-season produce it can use (optional ingredients). */
  optionalProduce: string[];
  theme?: SeasonalTheme;
  /** Higher = more seasonal. 0 = not seasonal at all. */
  score: number;
}

/** Points per needed in-season ingredient, per optional one, and for a theme match. */
const W_PRODUCE = 2;
const W_OPTIONAL = 0.5;
const W_THEME = 3;

export function seasonalInfo(recipe: Recipe, date: Date, staples: string[] = []): SeasonalInfo {
  const produce: string[] = [];
  const optionalProduce: string[] = [];
  for (const ing of recipe.ingredients) {
    if (staples.length && isStaple(ing.name, staples)) continue;
    if (!isInSeasonIngredient(ing.name, date)) continue;
    (ing.optional ? optionalProduce : produce).push(ing.name);
  }
  const theme = themeMatch(recipe, date);
  const score = produce.length * W_PRODUCE + optionalProduce.length * W_OPTIONAL + (theme ? W_THEME : 0);
  return { produce, optionalProduce, theme, score };
}

/** For the Seasonal filter: uses in-season produce, or fits today's comfort theme. */
export function isSeasonalRecipe(recipe: Recipe, date: Date, staples: string[] = []): boolean {
  const info = seasonalInfo(recipe, date, staples);
  return info.produce.length > 0 || !!info.theme;
}

export interface SeasonalPick {
  recipe: Recipe;
  info: SeasonalInfo;
  /** Counted ingredients you'd still need to buy (from the existing matcher). */
  missing: string[];
  canMake: boolean;
  /** You have at least half of what it needs, and need at most 2 things. */
  mostly: boolean;
  /** One line for the card: "In season: kale, leek · Soup & stew weather". */
  reason: string;
}

export interface SeasonalInput {
  recipes: Recipe[];
  inventory: InventoryItem[];
  staples: string[];
  /** Allergies of whoever you're cooking for: those recipes are left out. */
  allergies: string[];
  today: Date;
  /** Show at most this many (default 8). */
  max?: number;
  /** Top up with comfort-theme recipes when fewer than this use seasonal produce (default 4). */
  min?: number;
}

function reasonFor(info: SeasonalInfo, date: Date): string {
  const parts: string[] = [];
  let names = [...info.produce, ...info.optionalProduce];
  // In Spanish, name the produce itself ("poro"), not the recipe's English ingredient.
  if (getLanguage() !== 'en') names = [...new Set(names.map((n) => produceLabel(inSeasonMatch(n, date) ?? n)))];
  if (names.length) parts.push(t('tonight.seasonal.inSeason', { names: names.slice(0, 3).join(', ') }));
  if (info.theme) parts.push(themeLabel(info.theme));
  return parts.join(' · ');
}

/**
 * "In season now": recipes that use this month's produce, the ones you can
 * mostly make from what you have first, then the most seasonal.
 */
export function seasonalPicks(input: SeasonalInput): SeasonalPick[] {
  const { today, staples } = input;
  const max = input.max ?? 8;
  const min = input.min ?? 4;
  const seen = new Set<string>();
  const all: SeasonalPick[] = [];
  for (const recipe of input.recipes) {
    // One copy of each dish (saved copies and variants can share a title).
    const key = recipe.title.toLowerCase();
    if (seen.has(key)) continue;
    if (violatesAllergies(recipe, input.allergies)) continue;
    const info = seasonalInfo(recipe, today, staples);
    if (info.score === 0) continue;
    seen.add(key);
    // entryFor is the matcher's "what do you have" (countedIngredients + findItemFor).
    const e = entryFor(recipe, input.inventory, staples, [], today);
    const counted = countedIngredients(recipe, staples).length;
    const have = counted - e.missing.length;
    const mostly = e.canMake || (counted > 0 && have / counted >= 0.5 && e.missing.length <= 2);
    all.push({ recipe, info, missing: e.missing, canMake: e.canMake, mostly, reason: reasonFor(info, today) });
  }

  const rank = (a: SeasonalPick, b: SeasonalPick) =>
    Number(b.canMake) - Number(a.canMake) ||
    Number(b.mostly) - Number(a.mostly) ||
    b.info.score - a.info.score ||
    a.missing.length - b.missing.length ||
    a.recipe.minutes - b.recipe.minutes ||
    a.recipe.title.localeCompare(b.recipe.title);

  const withProduce = all.filter((p) => p.info.produce.length > 0).sort(rank);
  const out = withProduce.slice(0, max);
  if (out.length < min) {
    const rest = all.filter((p) => p.info.produce.length === 0).sort(rank);
    out.push(...rest.slice(0, min - out.length));
  }
  return out;
}

/**
 * The Seasonal filter on Collections: each collection cut down to its seasonal
 * recipes, and collections left with none dropped.
 */
export function seasonalCollections(collections: Collection[], date: Date, staples: string[] = []): Collection[] {
  return collections
    .map((c) => {
      const entries = c.entries.filter((e) => isSeasonalRecipe(e.recipe, date, staples));
      return { ...c, entries, canMakeNow: entries.filter((e) => e.canMake).length };
    })
    .filter((c) => c.entries.length > 0);
}
