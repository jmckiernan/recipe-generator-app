// "Sweet ways to use it up" on Tonight: desserts and bakes that use what's about
// to go. Soft bananas, the last of the berries, milk or cream near its date and a
// lonely lemon are what baking is good at saving, so they get their own card
// instead of competing with dinners in the main list.

import { suggest } from './matcher';
import type { InventoryItem, Profile, Rating, Recipe, Suggestion } from './types';

/** How many ideas the card shows. */
export const SWEET_RESCUE_LIMIT = 3;
/** Desserts are a nice-to-have: at most this many things to buy. */
export const SWEET_RESCUE_MAX_BUY = 2;

/**
 * Desserts and bakes that use at least one item expiring within the profile's warning
 * window, best first. The same ranking as Tonight (allergies, taste, budget mode), with
 * the meal set to dessert.
 */
export function sweetRescues(
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Profile,
  ratings: Rating[],
  today: Date = new Date(),
  limit = SWEET_RESCUE_LIMIT,
): Suggestion[] {
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  for (const s of suggest(recipes, inventory, profile, ratings, { canBuy: SWEET_RESCUE_MAX_BUY, meal: 'dessert' }, today)) {
    if (s.usesExpiring.length === 0) continue;
    // One version of a dish (a saved copy and the built-in share a title).
    const key = s.recipe.title.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}
