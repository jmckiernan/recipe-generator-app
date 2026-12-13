// Recipe bank first, AI second. Suggestions come from recipes already on the
// phone (built-in + saved + the shared bank). When few of them are good matches
// for what you have, Tonight offers fresh AI ideas, and those get saved back to
// the bank on the server (server/bank.ts), so the next person with the same
// food finds them without an AI call.

import type { InventoryItem, Suggestion } from './types';

/** Fewer good matches than this and Tonight offers AI ideas. */
export const ENOUGH_GOOD_MATCHES = 3;

/**
 * A good match uses at least two of your foods (or your only one), or uses
 * something that's about to expire. Filters (time, kinds, what you'd buy)
 * have already been applied by `suggest`.
 */
export function isGoodMatch(s: Suggestion, foodsYouHave: number): boolean {
  return s.usesExpiring.length > 0 || s.have.length >= Math.min(2, Math.max(1, foodsYouHave));
}

export function bankCoverage(
  suggestions: Suggestion[],
  inventory: InventoryItem[],
  enough = ENOUGH_GOOD_MATCHES,
): { good: number; offerAi: boolean } {
  const foods = inventory.filter((i) => i.category !== 'leftovers').length;
  const good = suggestions.filter((s) => s.recipe.source !== 'ai' && isGoodMatch(s, foods)).length;
  return { good, offerAi: foods > 0 && good < enough };
}
