// "Want to cook": bookmarked recipes, with what you'd still need to buy and
// whether one has an allergen for whoever you're cooking for. Pure so it can be
// tested; the bookmarks themselves are the `bookmarked` flag on recipe_marks.

import type { InventoryItem, Recipe } from './types';
import { isStaple } from './matcher';
import { findItemFor } from './inventory';
import { violatesAllergies } from './taste';
import { t } from '../i18n';

export interface CookLaterEntry {
  recipe: Recipe;
  /** Non-staple, non-optional ingredients you don't have. */
  missing: string[];
  /** Contains an allergy of you or whoever you're cooking for. */
  unsafe: boolean;
}

/**
 * Bookmarked recipes in the order they were bookmarked (newest first), except
 * that ones you can make right now come first. Bookmarks whose recipe no
 * longer exists are skipped.
 */
export function cookLaterList(
  bookmarkIds: string[],
  findRecipe: (id: string) => Recipe | undefined,
  inventory: InventoryItem[],
  staples: string[],
  allergies: string[],
  today: Date = new Date(),
): CookLaterEntry[] {
  const entries: CookLaterEntry[] = [];
  for (const id of bookmarkIds) {
    const recipe = findRecipe(id);
    if (!recipe) continue;
    const missing = recipe.ingredients
      .filter((i) => !i.optional && !isStaple(i.name, staples) && !findItemFor(inventory, i.name, today))
      .map((i) => i.name);
    entries.push({ recipe, missing, unsafe: violatesAllergies(recipe, allergies) });
  }
  const rank = (e: CookLaterEntry) => (e.unsafe ? 2 : e.missing.length === 0 ? 0 : 1);
  // Array.prototype.sort is stable, so bookmark order is kept within each group.
  return entries.sort((a, b) => rank(a) - rank(b));
}

/** "Ready now", "Need eggs", "Need 3: eggs, milk, flour". */
export function missingLabel(missing: string[]): string {
  if (missing.length === 0) return t('library.bookmarks.readyNow');
  if (missing.length === 1) return t('library.bookmarks.needOne', { item: missing[0] });
  const list = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ', …' : '');
  return t('library.bookmarks.needMany', { count: missing.length, items: list });
}
