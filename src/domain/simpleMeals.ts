// Simple meals: dishes made from 2, 3 or 4 ingredients, counted honestly.
//
// Only salt, pepper, cooking oil and water are free. Everything else counts,
// butter, sugar, flour and soy sauce included (Tonight's 2/3 filter treats those
// as staples), so "3 ingredients" means three things to buy or have. Optional
// garnishes don't count. The recipe bank generator checks its simple dishes with
// the same rule (scripts/recipe-bank/validate.ts), so the screen and the checks agree.
//
// Your staples still count as ingredients here, but you're assumed to have them,
// so they never make a dish "missing" something.

import type { InventoryItem, Recipe, RecipeIngredient } from './types';
import type { TablePrefs } from './household';
import { englishFood } from './spanishFood';
import { memoString } from './memo';
import { matchName, singularize } from './normalize';
import { findItemFor } from './inventory';
import { expiringItems, isStaple } from './matcher';
import { tablePenalty, violatesAllergies } from './taste';
import { fitsMeal, isBreakfast } from './recipeTypes';

/** The most ingredients a simple meal has. */
export const MAX_SIMPLE = 4;

/** The ingredient counts the Simple meals screen offers. A 1-ingredient dish is shown with the 2s. */
export const SIMPLE_COUNTS = [2, 3, 4] as const;
export type SimpleCount = (typeof SIMPLE_COUNTS)[number];

/** The free foods, in the order they're named: "3 ingredients + salt, pepper, oil". */
export const FREE_FOODS = ['salt', 'pepper', 'oil', 'water'] as const;
export type FreeFood = (typeof FREE_FOODS)[number];

// Plain cooking oils are free; oils that are a flavor (sesame, chili, truffle, coconut,
// peanut) count, and so do butter and ghee.
const OIL_KIND =
  '(?:extra[- ]virgin olive|light olive|mild olive|good olive|olive|vegetable|canola|neutral|cooking|sunflower|grapeseed|avocado|corn|safflower|rapeseed|frying|high[- ]heat)';

const FREE: [FreeFood, RegExp][] = [
  // Not "garlic salt", "celery salt" or "smoked salt": those are seasonings. "Salt and pepper" on one line is free too.
  ['salt', /^(?:(?:kosher|sea|flaky|flaky sea|fine|fine sea|coarse|coarse sea|coarse kosher|table|maldon)\s+)?salt(?:\s+flake)?$|^salt and (?:black )?pepper$/],
  // Not "bell pepper", "red pepper flake", "white pepper" or "pepper jack": only black pepper.
  ['pepper', /^(?:(?:fresh(?:ly)?\s+)?(?:ground|cracked|coarsely ground|coarsely cracked|coarse)\s+)?(?:black\s+)?pepper(?:corn)?$/],
  ['oil', new RegExp(`^(?:${OIL_KIND}\\s+)?oil(?:\\s+(?:cooking\\s+)?spray)?$|^(?:nonstick\\s+)?cooking spray$`)],
  // "Reserved pasta water" too, but not sparkling, coconut or tonic water.
  ['water', /^(?:(?:cold|ice|ice-cold|hot|warm|boiling|filtered|tap|salted|reserved|starchy)\s+)*(?:pasta\s+)?(?:cooking\s+)?water$|^ice(?: cube)?$/],
];

function cleanEnglish(name: string): string {
  const words = (englishFood(name) ?? name)
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ');
  words[words.length - 1] = singularize(words[words.length - 1]);
  return words.join(' ');
}

/**
 * Which free food an ingredient is (salt, pepper, oil or water), or undefined if
 * it counts. Spanish names work too ("sal", "aceite de oliva").
 */
export const freeFood = memoString((name: string): FreeFood | undefined => {
  const n = cleanEnglish(name);
  return FREE.find(([, re]) => re.test(n))?.[0];
});

/** The ingredients that count: not optional, and not salt, pepper, oil or water. */
export function simpleIngredients(r: Pick<Recipe, 'ingredients'>): RecipeIngredient[] {
  return r.ingredients.filter((i) => !i.optional && !freeFood(i.name));
}

const countCache = new WeakMap<Recipe, number>();

/** How many ingredients the recipe really has. Cached per recipe object (recipes are never edited in place). */
export function simpleCount(r: Recipe): number {
  let n = countCache.get(r);
  if (n === undefined) countCache.set(r, (n = simpleIngredients(r).length));
  return n;
}

/** A simple meal: 1 to 4 ingredients that count. */
export function isSimpleMeal(r: Recipe): boolean {
  const n = simpleCount(r);
  return n >= 1 && n <= MAX_SIMPLE;
}

/** The screen's bucket for a count: 1-ingredient dishes go with the 2s. Undefined if it isn't simple. */
export function simpleBucket(r: Recipe): SimpleCount | undefined {
  const n = simpleCount(r);
  if (n < 1 || n > MAX_SIMPLE) return undefined;
  return n <= 2 ? 2 : (n as SimpleCount);
}

/** The free foods a recipe uses, in the usual order: ["salt", "pepper", "oil"]. */
export function freeFoodsUsed(r: Pick<Recipe, 'ingredients'>): FreeFood[] {
  const used = new Set(r.ingredients.map((i) => freeFood(i.name)).filter((f): f is FreeFood => !!f));
  return FREE_FOODS.filter((f) => used.has(f));
}

/** The Simple meals screen's kinds of dish. */
export type SimpleKind = 'breakfast' | 'main' | 'snack' | 'sweet';
export const SIMPLE_KINDS: SimpleKind[] = ['breakfast', 'main', 'snack', 'sweet'];

const hasTag = (r: Recipe, ...tags: string[]) => r.tags.some((t) => tags.includes(t.toLowerCase()));
const SWEET_TITLE =
  /\b(cookies?|brownies?|blondies?|cakes?|cupcakes?|fudge|truffles?|mousse|ice cream|sorbet|popsicles?|bark|candy|candies|caramels?|meringues?|macaroons?|tarts?|pies?|cobbler|crumble|pudding|custard|nice cream|affogato|s'mores)\b/;

export function isSweet(r: Recipe): boolean {
  if (hasTag(r, 'dessert', 'sweet')) return true;
  if (hasTag(r, 'breakfast', 'lunch', 'dinner', 'side', 'snack')) return false;
  // Built-in and your own recipes are tagged unevenly, so the title decides there.
  return SWEET_TITLE.test(r.title.toLowerCase());
}

/** Which kind a recipe is, for the screen's chips. Sweets win over breakfast (a breakfast cookie is a sweet). */
export function simpleKind(r: Recipe): SimpleKind {
  if (isSweet(r)) return 'sweet';
  if (hasTag(r, 'snack', 'side')) return 'snack';
  if (isBreakfast(r)) return 'breakfast';
  return fitsMeal(r, 'lunch') || fitsMeal(r, 'dinner') ? 'main' : 'snack';
}

export interface SimpleEntry {
  recipe: Recipe;
  /** Ingredients that count (1 to 4). */
  count: number;
  /** The ingredients that count, with whether you have each. Staples count as had. */
  ingredients: { name: string; have: boolean }[];
  /** Counted ingredients you don't have. */
  missing: string[];
  /** Foods from My Food it uses that expire soon. */
  usesExpiring: string[];
}

export interface SimpleUnlock {
  /** The ingredient to buy, as recipes name it. */
  name: string;
  /** Simple meals it completes: you have everything else. */
  recipes: Recipe[];
}

export interface SimpleView {
  /** You have every ingredient (staples count as had). */
  canMake: SimpleEntry[];
  /** One ingredient short, and you have the rest. */
  oneAway: SimpleEntry[];
  /** Everything else: two or more short, or a one-ingredient dish you don't have. */
  more: SimpleEntry[];
  /** The ingredients that would complete the most one-away meals, best first (at most 3). */
  unlocks: SimpleUnlock[];
  /** How many simple meals there are per count, for the kind picked (before the count filter). */
  counts: Record<SimpleCount, number>;
  /** How many there are per kind, for the count picked (before the kind filter). */
  kinds: Record<SimpleKind, number>;
  /** All shown, before splitting. */
  total: number;
}

export interface SimpleInput {
  /** Main recipes (saved, bank, built-in), as in the app's allRecipes. */
  recipes: Recipe[];
  inventory: InventoryItem[];
  /** Always-on-hand foods: they still count as ingredients, but you have them. */
  staples: string[];
  /** Allergies of whoever you're cooking for (planningProfile.allergies). A hard filter. */
  allergies: string[];
  expiryWarnDays: number;
  /** Only this many ingredients (2 also covers 1-ingredient dishes). Undefined = any. */
  count?: SimpleCount;
  kind?: SimpleKind;
  /** Dislikes and spice preferences at the table: those dishes go later, never away. */
  tablePrefs?: TablePrefs;
  today?: Date;
}

/** Most unlock suggestions shown. */
const MAX_UNLOCKS = 3;

/** Every simple meal, split by what you have, plus what to buy to make the most of them. */
export function simpleMealsView(input: SimpleInput): SimpleView {
  const today = input.today ?? new Date();
  const expiring = new Set(expiringItems(input.inventory, input.expiryWarnDays, today));
  const counts: Record<SimpleCount, number> = { 2: 0, 3: 0, 4: 0 };
  const kinds: Record<SimpleKind, number> = { breakfast: 0, main: 0, snack: 0, sweet: 0 };
  const shown: { e: SimpleEntry; penalty: number }[] = [];
  const seen = new Set<string>();

  for (const recipe of input.recipes) {
    if (seen.has(recipe.id)) continue;
    const bucket = simpleBucket(recipe);
    if (!bucket) continue;
    if (violatesAllergies(recipe, input.allergies)) continue;
    seen.add(recipe.id);
    const kind = simpleKind(recipe);
    if (!input.kind || input.kind === kind) counts[bucket] += 1;
    if (!input.count || input.count === bucket) kinds[kind] += 1;
    if ((input.kind && input.kind !== kind) || (input.count && input.count !== bucket)) continue;

    const ingredients: SimpleEntry['ingredients'] = [];
    const missing: string[] = [];
    const usesExpiring = new Set<string>();
    for (const ing of simpleIngredients(recipe)) {
      const item = findItemFor(input.inventory, ing.name, today);
      const have = !!item || isStaple(ing.name, input.staples);
      ingredients.push({ name: ing.name, have });
      if (!have) missing.push(ing.name);
      if (item && expiring.has(item)) usesExpiring.add(item.name);
    }
    shown.push({
      e: { recipe, count: ingredients.length, ingredients, missing, usesExpiring: [...usesExpiring] },
      penalty: tablePenalty(recipe, input.tablePrefs),
    });
  }

  // Food that's about to expire first, then nobody-minds dishes, then the fewest
  // ingredients, the quickest, and the title, so the order is stable.
  shown.sort(
    (a, b) =>
      b.e.usesExpiring.length - a.e.usesExpiring.length ||
      a.penalty - b.penalty ||
      a.e.count - b.e.count ||
      (a.e.recipe.minutes || 999) - (b.e.recipe.minutes || 999) ||
      a.e.recipe.title.localeCompare(b.e.recipe.title),
  );
  const entries = shown.map((s) => s.e);
  // One thing away means you have the rest: a one-ingredient dish you have none of is
  // just shopping, so it waits under More with the others.
  const isOneAway = (e: SimpleEntry) => e.missing.length === 1 && e.count > 1;
  const oneAway = entries.filter(isOneAway);
  return {
    canMake: entries.filter((e) => e.missing.length === 0),
    oneAway,
    more: entries.filter((e) => e.missing.length > 0 && !isOneAway(e)),
    unlocks: unlocksFrom(oneAway),
    counts,
    kinds,
    total: entries.length,
  };
}

/**
 * The missing ingredients that would complete the most meals, grouped by food ("feta"
 * and "feta cheese" together, "scallions" with "green onion"), named by the plainest name.
 */
function unlocksFrom(oneAway: SimpleEntry[]): SimpleUnlock[] {
  const byFood = new Map<string, SimpleUnlock>();
  for (const e of oneAway) {
    const name = e.missing[0];
    const key = matchName(name);
    const u = byFood.get(key);
    if (!u) byFood.set(key, { name, recipes: [e.recipe] });
    else {
      u.recipes.push(e.recipe);
      if (name.length < u.name.length) u.name = name;
    }
  }
  return [...byFood.values()]
    .filter((u) => u.recipes.length >= 2)
    .sort((a, b) => b.recipes.length - a.recipes.length || a.name.localeCompare(b.name))
    .slice(0, MAX_UNLOCKS);
}
