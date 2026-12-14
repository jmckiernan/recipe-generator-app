// Shopping list suggestions (feature #7): what to buy, and why.

import type { InventoryItem, Profile, Rating, Recipe, ShoppingItem } from './types';
import { ingredientMatches } from './normalize';
import { unlockSuggestions } from './matcher';
import { adjacentSuggestions, buildTaste, isAllergen } from './taste';
import { findItemFor } from './inventory';
import { t } from '../i18n';

export interface ListSuggestion {
  name: string;
  reason: string;
}

/** True if an item with this name is already on the list (unchecked). */
export function onList(list: ShoppingItem[], name: string): boolean {
  return list.some((l) => !l.checked && (ingredientMatches(l.name, name) || ingredientMatches(name, l.name)));
}

/**
 * Suggestions for the shopping list, in priority order:
 * 1. Things you regularly use up and don't have right now ("you usually have eggs").
 * 2. Single ingredients that unlock the most recipes.
 * 3. New ingredients you'd probably like, based on your taste.
 * 4. More ingredients that unlock recipes, up to `unlocks` in all.
 */
export function listSuggestions(args: {
  inventory: InventoryItem[];
  recipes: Recipe[];
  profile: Profile;
  ratings: Rating[];
  list: ShoppingItem[];
  /** name → how many times it was used up (from the usage log). */
  usedCounts: Map<string, number>;
  today?: Date;
  /** How many recipe-unlocking ingredients to suggest. The best 4 come before the taste picks. */
  unlocks?: number;
}): ListSuggestion[] {
  const { inventory, recipes, profile, ratings, list, usedCounts } = args;
  const today = args.today ?? new Date();
  const out: ListSuggestion[] = [];
  const add = (s: ListSuggestion) => {
    if (onList(list, s.name)) return;
    if (out.some((o) => ingredientMatches(o.name, s.name))) return;
    if (isAllergen(s.name, profile.allergies)) return;
    out.push(s);
  };

  const regulars = [...usedCounts.entries()]
    .filter(([name, n]) => n >= 2 && !name.startsWith('leftover') && !findItemFor(inventory, name, today))
    .sort((a, b) => b[1] - a[1]);
  for (const [name, n] of regulars.slice(0, 5)) add({ name, reason: t('food.suggest.usedUp', { count: n }) });

  const unlocks = unlockSuggestions(recipes, inventory, profile, today).slice(0, args.unlocks ?? 4);
  const addUnlock = (u: (typeof unlocks)[number]) =>
    add({
      name: u.ingredient,
      reason: t('food.suggest.unlocks', { count: u.unlocks.length, names: u.unlocks.slice(0, 2).join(', ') }),
    });
  unlocks.slice(0, 4).forEach(addUnlock);

  const taste = buildTaste(profile, ratings);
  for (const a of adjacentSuggestions(taste, inventory.map((i) => i.name)).slice(0, 2)) {
    add({ name: a.name, reason: t('food.suggest.tryIt', { because: a.because, why: a.why }) });
  }
  unlocks.slice(4).forEach(addUnlock);
  return out;
}
