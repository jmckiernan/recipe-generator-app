// Curated collections on the Collections screen: "Weeknight in 20", "High-protein",
// each cuisine with enough dishes, and so on. Every collection is a rule over
// fields recipes already have (tags, minutes, cuisine, nutrition, ingredients),
// never a hand-picked list, so new bank recipes land in the right places by
// themselves. Bank dishes, built-in recipes, and your saved recipes all count.
//
// Allergies are a hard filter, as on Tonight: a recipe with an allergen for
// whoever you're cooking for is left out of every collection.

import type { InventoryItem, Recipe } from './types';
import { countedIngredients, expiringItems } from './matcher';
import { findItemFor } from './inventory';
import { tablePenalty, violatesAllergies } from './taste';
import type { TablePrefs } from './household';
import { RECIPE_TYPES, type RecipeTypeId } from './recipeTypes';
import { readyMinutes } from './waitTime';

/** Collections smaller than this are skipped. */
export const MIN_COLLECTION = 8;
/** A cuisine needs this many dishes to get its own collection. */
export const MIN_CUISINE = 12;
/** "Uses what's expiring" is personal, so a few recipes are enough. */
export const MIN_EXPIRING = 3;
/** "New this week": bank recipes added or changed within this many days. */
export const NEW_DAYS = 7;
/**
 * …unless that's most of the bank, which happens right after a first download
 * or a full reload of the bank: then nothing is really "new" and it's skipped.
 */
export const NEW_MAX_SHARE = 0.4;

export interface CollectionEntry {
  recipe: Recipe;
  /** Counted ingredients (not staples, not optional) you don't have. */
  missing: string[];
  /** You have every counted ingredient. */
  canMake: boolean;
  /** Foods from My Food it uses that expire soon. */
  usesExpiring: string[];
}

export interface Collection {
  id: string;
  title: string;
  blurb: string;
  icon: string;
  entries: CollectionEntry[];
  /** How many entries you can make now with what's in My Food. */
  canMakeNow: number;
}

export interface CollectionInput {
  /** Main recipes (saved, bank, built-in), as in the app's allRecipes. */
  recipes: Recipe[];
  inventory: InventoryItem[];
  staples: string[];
  /** Allergies of whoever you're cooking for (planningProfile.allergies). */
  allergies: string[];
  expiryWarnDays: number;
  /** When each bank recipe last changed on the server (bank_recipes.updated_at), by id. */
  bankUpdatedAt?: Map<string, string>;
  /** Dislikes and spice preferences of whoever you're cooking for: those recipes go later, never away. */
  tablePrefs?: TablePrefs;
  today?: Date;
}

const typeTest = (id: RecipeTypeId) => RECIPE_TYPES.find((t) => t.id === id)!.test;
const hasTag = (r: Recipe, ...tags: string[]) => r.tags.some((t) => tags.includes(t.toLowerCase()));
const title = (r: Recipe) => r.title.toLowerCase();

interface Rule {
  id: string;
  title: string;
  blurb: string;
  icon: string;
  test: (r: Recipe) => boolean;
}

/** The fixed collections, in the order they're shown. Exported for tests. */
export const RULES: Rule[] = [
  {
    id: 'weeknight-20',
    title: 'Weeknight in 20',
    blurb: 'On the table in 20 minutes or less',
    icon: '⚡',
    test: (r) => r.minutes > 0 && readyMinutes(r) <= 20,
  },
  {
    id: 'one-pan',
    title: 'One-pot & sheet-pan',
    blurb: 'One pan, pot, or tray, so less washing up',
    icon: '🍳',
    test: (r) =>
      hasTag(r, 'one-pot', 'one-pan', 'sheet-pan', 'skillet') ||
      /\b(one[- ]pot|one[- ]pan|sheet[- ]pan|skillet|traybake)\b/.test(title(r)),
  },
  {
    id: 'high-protein',
    title: 'High-protein',
    blurb: '30 g of protein or more a serving',
    icon: '💪',
    test: typeTest('high-protein'),
  },
  {
    id: 'vegetarian',
    title: 'Vegetarian',
    blurb: 'No meat or fish',
    icon: '🥦',
    test: typeTest('vegetarian'),
  },
  {
    id: 'breakfast',
    title: 'Breakfast & brunch',
    blurb: 'Eggs, pancakes, oats, and more',
    icon: '🥞',
    test: typeTest('breakfast'),
  },
  {
    id: 'comfort',
    title: 'Comfort food',
    blurb: 'Warm, filling classics',
    icon: '🍲',
    test: typeTest('comfort'),
  },
  {
    id: 'under-500',
    title: 'Under 500 calories',
    blurb: 'Full meals under 500 kcal a serving',
    icon: '🥗',
    // Needs real nutrition (bank recipes); sides aren't a meal.
    test: (r) => !!r.nutrition && r.nutrition.kcal > 0 && r.nutrition.kcal < 500 && !hasTag(r, 'side'),
  },
  {
    id: 'no-cook',
    title: 'No-cook',
    blurb: 'No stove, no oven: just chop, mix and serve',
    icon: '🥙',
    test: typeTest('no-cook'),
  },
  {
    id: 'no-bake',
    title: 'No-bake desserts',
    blurb: 'Sweet things that set in the fridge, not the oven',
    icon: '🍫',
    test: typeTest('no-bake'),
  },
  {
    id: 'microwave',
    title: 'Microwave meals',
    blurb: 'Made start to finish in the microwave',
    icon: '⏲️',
    // Built for the microwave (tag or title). "Microwave to reheat" in a step doesn't count.
    test: typeTest('microwave'),
  },
];

/** Cuisines that read better together ("tex-mex" with "mexican"). Others use their own name. */
const CUISINE_FAMILY: Record<string, string> = {
  'italian-american': 'italian',
  'tex-mex': 'mexican',
  southwestern: 'mexican',
  'chinese-american': 'chinese',
  'thai-inspired': 'thai',
  'vietnamese-american': 'vietnamese',
  greek: 'mediterranean',
  'middle eastern': 'mediterranean',
  lebanese: 'mediterranean',
  turkish: 'mediterranean',
  moroccan: 'mediterranean',
  egyptian: 'mediterranean',
  cajun: 'southern',
  cuban: 'caribbean',
  jamaican: 'caribbean',
  'puerto rican': 'caribbean',
  dominican: 'caribbean',
  trinidadian: 'caribbean',
  irish: 'british',
  scottish: 'british',
  welsh: 'british',
  english: 'british',
  peruvian: 'latin american',
  argentinian: 'latin american',
  brazilian: 'latin american',
  colombian: 'latin american',
  chilean: 'latin american',
  venezuelan: 'latin american',
  salvadoran: 'latin american',
  german: 'central & eastern european',
  austrian: 'central & eastern european',
  polish: 'central & eastern european',
  hungarian: 'central & eastern european',
  czech: 'central & eastern european',
  ukrainian: 'central & eastern european',
  russian: 'central & eastern european',
  'eastern european': 'central & eastern european',
  indonesian: 'southeast asian',
  malaysian: 'southeast asian',
  filipino: 'southeast asian',
  singaporean: 'southeast asian',
  'west african': 'african',
  nigerian: 'african',
  ghanaian: 'african',
  senegalese: 'african',
  ethiopian: 'african',
  kenyan: 'african',
  tanzanian: 'african',
  'south african': 'african',
};

const CUISINE_TITLE: Record<string, { title: string; icon: string }> = {
  american: { title: 'American classics', icon: '🍔' },
  italian: { title: 'Italian', icon: '🍝' },
  mexican: { title: 'Mexican & Tex-Mex', icon: '🌮' },
  chinese: { title: 'Chinese', icon: '🥡' },
  japanese: { title: 'Japanese', icon: '🍣' },
  indian: { title: 'Indian', icon: '🍛' },
  french: { title: 'French', icon: '🥖' },
  mediterranean: { title: 'Mediterranean & Middle Eastern', icon: '🫒' },
  thai: { title: 'Thai', icon: '🌶️' },
  korean: { title: 'Korean', icon: '🍚' },
  southern: { title: 'Southern & Cajun', icon: '🍗' },
  vietnamese: { title: 'Vietnamese', icon: '🍜' },
  spanish: { title: 'Spanish', icon: '🥘' },
  caribbean: { title: 'Caribbean', icon: '🌴' },
  british: { title: 'British & Irish', icon: '🫖' },
  'latin american': { title: 'Latin American', icon: '🫓' },
  'central & eastern european': { title: 'Central & Eastern European', icon: '🥟' },
  'southeast asian': { title: 'Southeast Asian', icon: '🥥' },
  african: { title: 'African', icon: '🍲' },
};

/** The cuisine family a recipe belongs to, or undefined. */
export function cuisineFamily(r: Recipe): string | undefined {
  const c = r.cuisine?.toLowerCase().trim();
  if (!c) return undefined;
  return CUISINE_FAMILY[c] ?? c;
}

function cuisineTitle(family: string): { title: string; icon: string } {
  return CUISINE_TITLE[family] ?? { title: family.replace(/(^|[\s-])\w/g, (m) => m.toUpperCase()), icon: '🌍' };
}

/** Bank recipes changed within NEW_DAYS of today, unless that's most of the bank. */
export function newBankIds(updatedAt: Map<string, string> | undefined, today: Date = new Date()): Set<string> {
  if (!updatedAt?.size) return new Set();
  const since = today.getTime() - NEW_DAYS * 86_400_000;
  const ids = [...updatedAt].filter(([, at]) => {
    const t = Date.parse(at);
    return !Number.isNaN(t) && t >= since && t <= today.getTime() + 86_400_000;
  });
  if (ids.length > updatedAt.size * NEW_MAX_SHARE) return new Set();
  return new Set(ids.map(([id]) => id));
}

/** What you'd need and whether you can make it now, for one recipe. */
export function entryFor(
  recipe: Recipe,
  inventory: InventoryItem[],
  staples: string[],
  expiring: InventoryItem[],
  today: Date = new Date(),
): CollectionEntry {
  const counted = countedIngredients(recipe, staples);
  const missing: string[] = [];
  const usesExpiring = new Set<string>();
  for (const name of counted) {
    const item = findItemFor(inventory, name, today);
    if (!item) {
      missing.push(name);
      continue;
    }
    // findItemFor picks the soonest-expiring match, so this is the one to use up.
    if (expiring.includes(item)) usesExpiring.add(item.name);
  }
  return { recipe, missing, canMake: counted.length > 0 && missing.length === 0, usesExpiring: [...usesExpiring] };
}

function make(id: string, t: string, blurb: string, icon: string, entries: CollectionEntry[]): Collection {
  return { id, title: t, blurb, icon, entries, canMakeNow: entries.filter((e) => e.canMake).length };
}

/**
 * Every collection with enough recipes, in display order: the personal ones
 * (expiring, new) first, then the fixed ones, then cuisines by size.
 */
export function buildCollections(input: CollectionInput): Collection[] {
  const today = input.today ?? new Date();
  const expiring = expiringItems(input.inventory, input.expiryWarnDays, today);
  // Allergies first: nothing with an allergen goes anywhere.
  const safe = input.recipes.filter((r) => !violatesAllergies(r, input.allergies));
  // Dislikes rank lower: a stable sort keeps each collection's order otherwise.
  const ranked = input.tablePrefs ? sortByTable(safe, input.tablePrefs) : safe;
  const entries = ranked.map((r) => entryFor(r, input.inventory, input.staples, expiring, today));
  const out: Collection[] = [];

  const expiringEntries = entries
    .filter((e) => e.usesExpiring.length > 0)
    // Most expiring foods used first, then fewest to buy.
    .sort((a, b) => b.usesExpiring.length - a.usesExpiring.length || a.missing.length - b.missing.length);
  if (expiringEntries.length >= MIN_EXPIRING) {
    const names = [...new Set(expiringEntries.flatMap((e) => e.usesExpiring))];
    out.push(
      make(
        'expiring',
        "Uses what's expiring",
        `Recipes with your ${names.slice(0, 3).join(', ')}${names.length > 3 ? ', and more' : ''}`,
        '⏰',
        expiringEntries,
      ),
    );
  }

  const fresh = newBankIds(input.bankUpdatedAt, today);
  const newEntries = entries.filter((e) => e.recipe.source === 'bank' && fresh.has(e.recipe.id));
  if (newEntries.length >= MIN_COLLECTION) {
    out.push(make('new', 'New this week', 'Just added to the recipe bank', '✨', newEntries));
  }

  for (const rule of RULES) {
    const list = entries.filter((e) => rule.test(e.recipe));
    if (list.length >= MIN_COLLECTION) out.push(make(rule.id, rule.title, rule.blurb, rule.icon, list));
  }

  const byCuisine = new Map<string, CollectionEntry[]>();
  for (const e of entries) {
    const fam = cuisineFamily(e.recipe);
    if (!fam) continue;
    byCuisine.set(fam, [...(byCuisine.get(fam) ?? []), e]);
  }
  [...byCuisine]
    .filter(([, list]) => list.length >= MIN_CUISINE)
    .sort((a, b) => b[1].length - a[1].length)
    .forEach(([fam, list]) => {
      const { title: t, icon } = cuisineTitle(fam);
      out.push(make(`cuisine-${fam.replace(/[^a-z0-9]+/g, '-')}`, t, `${list.length} dishes`, icon, list));
    });

  return out;
}

/** Recipes nobody at the table minds first, then the rest, otherwise in the same order. */
export function sortByTable(recipes: Recipe[], prefs: TablePrefs): Recipe[] {
  const penalty = new Map(recipes.map((r) => [r, tablePenalty(r, prefs)]));
  return [...recipes].sort((a, b) => penalty.get(a)! - penalty.get(b)!);
}

export type CollectionSort = 'default' | 'can-make' | 'quickest' | 'az';

export const SORT_OPTIONS: { label: string; value: CollectionSort }[] = [
  { label: 'Suggested', value: 'default' },
  { label: 'Can make now', value: 'can-make' },
  { label: 'Quickest', value: 'quickest' },
  { label: 'A–Z', value: 'az' },
];

/** Sort a collection's recipes. "Can make now": ready first, then fewest to buy, then quickest. */
export function sortEntries(entries: CollectionEntry[], by: CollectionSort): CollectionEntry[] {
  const list = [...entries];
  if (by === 'can-make') {
    return list.sort(
      (a, b) =>
        Number(b.canMake) - Number(a.canMake) ||
        a.missing.length - b.missing.length ||
        readyMinutes(a.recipe) - readyMinutes(b.recipe) ||
        a.recipe.title.localeCompare(b.recipe.title),
    );
  }
  if (by === 'quickest') return list.sort((a, b) => readyMinutes(a.recipe) - readyMinutes(b.recipe) || a.recipe.title.localeCompare(b.recipe.title));
  if (by === 'az') return list.sort((a, b) => a.recipe.title.localeCompare(b.recipe.title));
  return list;
}

/** "You can make 3 now" / "Need 1: lime" / "Need 4 things". */
export function entryStatus(e: CollectionEntry): string {
  if (e.canMake) return 'You can make this now';
  if (e.missing.length === 0) return '';
  if (e.missing.length <= 2) return `Need ${e.missing.join(' and ')}`;
  return `Need ${e.missing.length} things`;
}
