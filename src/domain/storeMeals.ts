// Store meals: what you already have for one, what to buy and where, and the
// shopping list grouped by store. Pure logic, shared by the screens and the tests.

import type { InventoryItem, Profile, Recipe, RecipeIngredient, ShoppingItem, StoreId } from './types';
import { findItemFor } from './inventory';
import { ingredientMatches, splitAmount } from './normalize';
import { isStaple } from './matcher';
import { violatesAllergies } from './taste';
import { t } from '../i18n';

export interface MealLine {
  ing: RecipeIngredient;
  have: boolean;
}

export interface StoreMealView {
  recipe: Recipe;
  /** Products from the store, e.g. Thai Red Curry Sauce. */
  fromStore: MealLine[];
  /** Everything else that counts: the protein, pasta, tortillas. Staples and optional extras are left out. */
  plus: MealLine[];
  /** How many of the counted ingredients you already have. */
  have: number;
  total: number;
}

export function viewStoreMeal(recipe: Recipe, inventory: InventoryItem[], staples: string[], today: Date = new Date()): StoreMealView {
  const counted = recipe.ingredients.filter((i) => !i.optional && !isStaple(i.name, staples));
  const line = (ing: RecipeIngredient): MealLine => ({ ing, have: !!findItemFor(inventory, ing.name, today) });
  const fromStore = counted.filter((i) => i.product).map(line);
  const plus = counted.filter((i) => !i.product).map(line);
  const all = [...fromStore, ...plus];
  return { recipe, fromStore, plus, have: all.filter((l) => l.have).length, total: all.length };
}

/**
 * One store's meals, safe for your allergies, with the ones you're closest to
 * making first (then the quickest).
 */
export function rankStoreMeals(
  meals: Recipe[],
  store: StoreId,
  inventory: InventoryItem[],
  profile: Pick<Profile, 'allergies' | 'staples'>,
  today: Date = new Date(),
): { shown: StoreMealView[]; hiddenForAllergies: number } {
  const mine = meals.filter((r) => r.store === store);
  const safe = mine.filter((r) => !violatesAllergies(r, profile.allergies));
  // A meal of your own can count nothing (only staples and extras): it sorts as having none.
  const share = (v: StoreMealView) => (v.total ? v.have / v.total : 0);
  const shown = safe
    .map((r) => viewStoreMeal(r, inventory, profile.staples, today))
    .sort((a, b) => share(b) - share(a) || a.recipe.minutes - b.recipe.minutes);
  return { shown, hiddenForAllergies: mine.length - safe.length };
}

/** How a shopping list entry reads: the product as it's labeled in the store, or the plain ingredient. */
export function listName(ing: RecipeIngredient): string {
  // "pinch paprika" goes on the list as paprika.
  return (ing.product ?? splitAmount(ing.name).name).toLowerCase();
}

/**
 * What to add to the shopping list for a meal. When it's a store meal, everything goes
 * under that store, since you're shopping there anyway (the chicken thighs too).
 */
export function shoppingFor(
  recipe: Recipe,
  missing: RecipeIngredient[],
): { name: string; reason: string; store?: StoreId }[] {
  return missing.map((ing) => ({ name: listName(ing), reason: t('library.storeMeals.reasonFor', { title: recipe.title }), store: recipe.store }));
}

/** The list in store sections: each store in the order it first appears, then "anywhere". */
export function groupByStore(items: ShoppingItem[]): { store?: StoreId; items: ShoppingItem[] }[] {
  const groups = new Map<StoreId | undefined, ShoppingItem[]>();
  for (const i of items) {
    if (!groups.has(i.store)) groups.set(i.store, []);
    groups.get(i.store)!.push(i);
  }
  const anywhere = groups.get(undefined);
  groups.delete(undefined);
  const out: { store?: StoreId; items: ShoppingItem[] }[] = [...groups.entries()].map(([store, list]) => ({ store, items: list }));
  if (anywhere) out.push({ items: anywhere });
  return out;
}

/**
 * Store meals that use a product you scanned or bought: "Genova Pesto" → Pesto pasta.
 * Meals from the product's own store come first, and meals that break allergies are left out.
 */
export function mealsUsing(
  names: string[],
  meals: Recipe[],
  opts: { store?: StoreId; allergies?: string[]; limit?: number } = {},
): Recipe[] {
  const wanted = names.map((n) => n.trim().toLowerCase()).filter(Boolean);
  const hits = meals.filter(
    (r) =>
      !violatesAllergies(r, opts.allergies ?? []) &&
      r.ingredients.some((ing) => wanted.some((n) => ingredientMatches(n, ing.name))),
  );
  hits.sort((a, b) => Number(b.store === opts.store) - Number(a.store === opts.store) || a.minutes - b.minutes);
  return hits.slice(0, opts.limit ?? 6);
}
