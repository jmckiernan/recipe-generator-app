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
import { isBaking, isDessert, RECIPE_TYPES, type RecipeTypeId } from './recipeTypes';
import { recipeReady } from './recipeFacts';
import { recipeGear } from './search';
import { own } from './normalize';
import { joinList, t } from '../i18n';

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
  /**
   * Has an allergen for whoever you're cooking for. Only in your own collections
   * (domain/userCollections): built-in ones leave such recipes out.
   */
  unsafe?: boolean;
}

export interface Collection {
  id: string;
  title: string;
  blurb: string;
  icon: string;
  entries: CollectionEntry[];
  /** How many entries you can make now with what's in My Food. */
  canMakeNow: number;
  /** One you made (domain/userCollections): you can rename it and change what's in it. Built-in ones can't be changed. */
  mine?: boolean;
  /**
   * The Meal prep collection (domain/mealPrepCollection): yours to add to and take from,
   * like one you made, but it can't be renamed or deleted, and Meal prep plans from it.
   */
  mealPrep?: boolean;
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
  /** Protein first is on (domain/protein): the high-protein collection comes first of the fixed ones. */
  proteinFirst?: boolean;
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
  /** Simplest first: fewest foods to get, then quickest. Otherwise the recipes' own order. */
  simplestFirst?: boolean;
}

/** The fixed collections, in the order they're shown. Exported for tests. */
export const RULES: Rule[] = [
  {
    id: 'weeknight-20',
    get title() {
      return t('library.collections.rules.weeknight20.title');
    },
    get blurb() {
      return t('library.collections.rules.weeknight20.blurb');
    },
    icon: '⚡',
    test: (r) => r.minutes > 0 && recipeReady(r) <= 20,
  },
  {
    id: 'one-pan',
    get title() {
      return t('library.collections.rules.onePan.title');
    },
    get blurb() {
      return t('library.collections.rules.onePan.blurb');
    },
    icon: '🍳',
    test: (r) =>
      hasTag(r, 'one-pot', 'one-pan', 'sheet-pan', 'skillet') ||
      /\b(one[- ]pot|one[- ]pan|sheet[- ]pan|skillet|traybake)\b/.test(title(r)),
  },
  {
    id: 'high-protein',
    get title() {
      return t('library.collections.rules.highProtein.title');
    },
    get blurb() {
      return t('library.collections.rules.highProtein.blurb');
    },
    icon: '💪',
    test: typeTest('high-protein'),
  },
  {
    id: 'vegetarian',
    get title() {
      return t('library.collections.rules.vegetarian.title');
    },
    get blurb() {
      return t('library.collections.rules.vegetarian.blurb');
    },
    icon: '🥦',
    test: typeTest('vegetarian'),
  },
  {
    id: 'baby-friendly',
    get title() {
      return t('library.collections.rules.babyFriendly.title');
    },
    get blurb() {
      return t('library.collections.rules.babyFriendly.blurb');
    },
    icon: '👶',
    // Dishes the whole family can share with a baby (domain/baby.ts). Simple ones first:
    // a weeknight with a baby is no time for a long shopping list.
    test: typeTest('baby-friendly'),
    simplestFirst: true,
  },
  {
    id: 'breakfast',
    get title() {
      return t('library.collections.rules.breakfast.title');
    },
    get blurb() {
      return t('library.collections.rules.breakfast.blurb');
    },
    icon: '🥞',
    test: typeTest('breakfast'),
  },
  {
    id: 'dessert',
    get title() {
      return t('library.collections.rules.dessert.title');
    },
    get blurb() {
      return t('library.collections.rules.dessert.blurb');
    },
    icon: '🍰',
    // Ids match the recipe types, so searching "dessert" or "cookies" finds these.
    test: typeTest('dessert'),
  },
  {
    id: 'baking',
    get title() {
      return t('library.collections.rules.baking.title');
    },
    get blurb() {
      return t('library.collections.rules.baking.blurb');
    },
    icon: '🧁',
    // Cookies, cakes, pies and breads, sweet or savory (focaccia, dinner rolls).
    test: isBaking,
  },
  {
    id: 'cookies',
    get title() {
      return t('library.collections.rules.cookies.title');
    },
    get blurb() {
      return t('library.collections.rules.cookies.blurb');
    },
    icon: '🍪',
    test: typeTest('cookies'),
  },
  {
    id: 'cakes',
    get title() {
      return t('library.collections.rules.cakes.title');
    },
    get blurb() {
      return t('library.collections.rules.cakes.blurb');
    },
    icon: '🎂',
    test: typeTest('cakes'),
  },
  {
    id: 'pies',
    get title() {
      return t('library.collections.rules.pies.title');
    },
    get blurb() {
      return t('library.collections.rules.pies.blurb');
    },
    icon: '🥧',
    test: typeTest('pies'),
  },
  {
    id: 'breads',
    get title() {
      return t('library.collections.rules.breads.title');
    },
    get blurb() {
      return t('library.collections.rules.breads.blurb');
    },
    icon: '🍞',
    test: typeTest('breads'),
  },
  {
    id: 'comfort',
    get title() {
      return t('library.collections.rules.comfort.title');
    },
    get blurb() {
      return t('library.collections.rules.comfort.blurb');
    },
    icon: '🍲',
    test: typeTest('comfort'),
  },
  {
    id: 'under-500',
    get title() {
      return t('library.collections.rules.under500.title');
    },
    get blurb() {
      return t('library.collections.rules.under500.blurb');
    },
    icon: '🥗',
    // Needs real nutrition (bank recipes); sides, desserts and bakes aren't a meal.
    test: (r) => !!r.nutrition && r.nutrition.kcal > 0 && r.nutrition.kcal < 500 && !hasTag(r, 'side') && !isDessert(r) && !isBaking(r),
  },
  {
    id: 'no-cook',
    get title() {
      return t('library.collections.rules.noCook.title');
    },
    get blurb() {
      return t('library.collections.rules.noCook.blurb');
    },
    icon: '🥙',
    test: typeTest('no-cook'),
  },
  {
    id: 'no-bake',
    get title() {
      return t('library.collections.rules.noBake.title');
    },
    get blurb() {
      return t('library.collections.rules.noBake.blurb');
    },
    icon: '🍫',
    test: typeTest('no-bake'),
  },
  {
    id: 'microwave',
    get title() {
      return t('library.collections.rules.microwave.title');
    },
    get blurb() {
      return t('library.collections.rules.microwave.blurb');
    },
    icon: '⏲️',
    // Built for the microwave (tag or title). "Microwave to reheat" in a step doesn't count.
    test: typeTest('microwave'),
  },
  {
    id: 'copycats',
    get title() {
      return t('library.collections.rules.copycats.title');
    },
    get blurb() {
      return t('library.collections.rules.copycats.blurb');
    },
    icon: '🏷️',
    // Restaurant and bakery copycats: built in, and AI ideas you saved.
    test: (r) => !!r.copycat,
  },
];

/**
 * One collection per appliance with enough recipes ("Air fryer", "Ninja Creami"…), shown
 * after the fixed ones, biggest first. Never for pans and bakeware (sheet pan, baking
 * dishes, skillets): those are in nearly every kitchen. Ids are `gear-<tool id>`.
 */
export const GEAR_COLLECTIONS: { gear: string; key: GearCollectionKey; icon: string }[] = [
  { gear: 'air-fryer', key: 'airFryer', icon: '🍟' },
  { gear: 'pressure-cooker', key: 'pressureCooker', icon: '♨️' },
  { gear: 'slow-cooker', key: 'slowCooker', icon: '🫕' },
  { gear: 'high-speed-blender', key: 'highSpeedBlender', icon: '🌀' },
  { gear: 'ninja-creami', key: 'ninjaCreami', icon: '🍨' },
  { gear: 'food-processor', key: 'foodProcessor', icon: '🥕' },
  { gear: 'sous-vide', key: 'sousVide', icon: '🌡️' },
  { gear: 'flat-top-griddle', key: 'flatTopGriddle', icon: '🥓' },
  { gear: 'waffle-iron', key: 'waffleIron', icon: '🧇' },
  { gear: 'stand-mixer', key: 'standMixer', icon: '🎂' },
  { gear: 'smoker', key: 'smoker', icon: '🔥' },
  { gear: 'pizza-oven', key: 'pizzaOven', icon: '🍕' },
  { gear: 'rice-cooker', key: 'riceCooker', icon: '🍙' },
  { gear: 'toaster-oven', key: 'toasterOven', icon: '🍞' },
  { gear: 'bread-machine', key: 'breadMachine', icon: '🥯' },
  { gear: 'dehydrator', key: 'dehydrator', icon: '🍂' },
];

type GearCollectionKey = keyof typeof import('../i18n/locales/library').en.collections.gear;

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

const CUISINE_TITLE: Record<string, { title: () => string; icon: string }> = {
  american: { title: () => t('library.collections.cuisines.american'), icon: '🍔' },
  italian: { title: () => t('library.collections.cuisines.italian'), icon: '🍝' },
  mexican: { title: () => t('library.collections.cuisines.mexican'), icon: '🌮' },
  chinese: { title: () => t('library.collections.cuisines.chinese'), icon: '🥡' },
  japanese: { title: () => t('library.collections.cuisines.japanese'), icon: '🍣' },
  indian: { title: () => t('library.collections.cuisines.indian'), icon: '🍛' },
  french: { title: () => t('library.collections.cuisines.french'), icon: '🥖' },
  mediterranean: { title: () => t('library.collections.cuisines.mediterranean'), icon: '🫒' },
  thai: { title: () => t('library.collections.cuisines.thai'), icon: '🌶️' },
  korean: { title: () => t('library.collections.cuisines.korean'), icon: '🍚' },
  southern: { title: () => t('library.collections.cuisines.southern'), icon: '🍗' },
  vietnamese: { title: () => t('library.collections.cuisines.vietnamese'), icon: '🍜' },
  spanish: { title: () => t('library.collections.cuisines.spanish'), icon: '🥘' },
  caribbean: { title: () => t('library.collections.cuisines.caribbean'), icon: '🌴' },
  british: { title: () => t('library.collections.cuisines.british'), icon: '🫖' },
  'latin american': { title: () => t('library.collections.cuisines.latinAmerican'), icon: '🫓' },
  'central & eastern european': { title: () => t('library.collections.cuisines.centralEasternEuropean'), icon: '🥟' },
  'southeast asian': { title: () => t('library.collections.cuisines.southeastAsian'), icon: '🥥' },
  african: { title: () => t('library.collections.cuisines.african'), icon: '🍲' },
};

/** The cuisine family a recipe belongs to, or undefined. */
export function cuisineFamily(r: Recipe): string | undefined {
  const c = r.cuisine?.toLowerCase().trim();
  if (!c) return undefined;
  return own(CUISINE_FAMILY, c) ?? c;
}

function cuisineTitle(family: string): { title: string; icon: string } {
  const known = own(CUISINE_TITLE, family);
  if (known) return { title: known.title(), icon: known.icon };
  return { title: family.replace(/(^|[\s-])\w/g, (m) => m.toUpperCase()), icon: '🌍' };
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
        t('library.collections.expiringTitle'),
        t(names.length > 3 ? 'library.collections.expiringBlurbMore' : 'library.collections.expiringBlurb', {
          foods: names.slice(0, 3).join(', '),
        }),
        '⏰',
        expiringEntries,
      ),
    );
  }

  const fresh = newBankIds(input.bankUpdatedAt, today);
  const newEntries = entries.filter((e) => e.recipe.source === 'bank' && fresh.has(e.recipe.id));
  if (newEntries.length >= MIN_COLLECTION) {
    out.push(make('new', t('library.collections.newTitle'), t('library.collections.newBlurb'), '✨', newEntries));
  }

  const rules = input.proteinFirst ? [...RULES.filter((r) => r.id === 'high-protein'), ...RULES.filter((r) => r.id !== 'high-protein')] : RULES;
  for (const rule of rules) {
    const list = entries.filter((e) => rule.test(e.recipe));
    if (list.length < MIN_COLLECTION) continue;
    out.push(make(rule.id, rule.title, rule.blurb, rule.icon, rule.simplestFirst ? simplestFirst(list, input) : list));
  }

  GEAR_COLLECTIONS.map((g) => ({ g, list: entries.filter((e) => recipeGear(e.recipe).has(g.gear)) }))
    .filter(({ list }) => list.length >= MIN_COLLECTION)
    .sort((a, b) => b.list.length - a.list.length)
    .forEach(({ g, list }) => {
      out.push(
        make(
          `gear-${g.gear}`,
          t(`library.collections.gear.${g.key}.title`),
          t(`library.collections.gear.${g.key}.blurb`),
          g.icon,
          list,
        ),
      );
    });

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
      const { title: name, icon } = cuisineTitle(fam);
      out.push(make(`cuisine-${fam.replace(/[^a-z0-9]+/g, '-')}`, name, t('library.collections.dishes', { count: list.length }), icon, list));
    });

  return out;
}

/** Recipes nobody at the table minds first, then the rest, otherwise in the same order. */
/** Fewest foods to get first (staples and optional ones don't count), then quickest. Dislikes still go last. */
function simplestFirst(list: CollectionEntry[], input: CollectionInput): CollectionEntry[] {
  const prefs = input.tablePrefs;
  const key = new Map(
    list.map((e) => [
      e,
      [prefs ? tablePenalty(e.recipe, prefs) : 0, countedIngredients(e.recipe, input.staples).length, recipeReady(e.recipe)] as const,
    ]),
  );
  return [...list].sort((a, b) => {
    const x = key.get(a)!;
    const y = key.get(b)!;
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
}

export function sortByTable(recipes: Recipe[], prefs: TablePrefs): Recipe[] {
  const penalty = new Map(recipes.map((r) => [r, tablePenalty(r, prefs)]));
  return [...recipes].sort((a, b) => penalty.get(a)! - penalty.get(b)!);
}

export type CollectionSort = 'default' | 'can-make' | 'quickest' | 'az';

export const sortOptions = (): { label: string; value: CollectionSort }[] => [
  { label: t('library.collections.sort.default'), value: 'default' },
  { label: t('library.collections.sort.canMake'), value: 'can-make' },
  { label: t('library.collections.sort.quickest'), value: 'quickest' },
  { label: t('library.collections.sort.az'), value: 'az' },
];

/**
 * Sort a collection's recipes. "Can make now": ready first, then fewest to buy, then quickest.
 * Whatever the order, a recipe with an allergen (only in your own collections) stays last.
 */
export function sortEntries(entries: CollectionEntry[], by: CollectionSort): CollectionEntry[] {
  const list = [...entries];
  const unsafeLast = (a: CollectionEntry, b: CollectionEntry) => Number(!!a.unsafe) - Number(!!b.unsafe);
  if (by === 'can-make') {
    return list.sort(
      (a, b) =>
        unsafeLast(a, b) ||
        Number(b.canMake) - Number(a.canMake) ||
        a.missing.length - b.missing.length ||
        recipeReady(a.recipe) - recipeReady(b.recipe) ||
        a.recipe.title.localeCompare(b.recipe.title),
    );
  }
  if (by === 'quickest') {
    return list.sort((a, b) => unsafeLast(a, b) || recipeReady(a.recipe) - recipeReady(b.recipe) || a.recipe.title.localeCompare(b.recipe.title));
  }
  if (by === 'az') return list.sort((a, b) => unsafeLast(a, b) || a.recipe.title.localeCompare(b.recipe.title));
  return list.sort(unsafeLast);
}

/** "You can make 3 now" / "Need 1: lime" / "Need 4 things". */
export function entryStatus(e: CollectionEntry): string {
  if (e.canMake) return t('library.collections.canMakeThis');
  if (e.missing.length === 0) return '';
  if (e.missing.length <= 2) return t('library.collections.need', { items: joinList(e.missing) });
  return t('library.collections.needThings', { count: e.missing.length });
}
