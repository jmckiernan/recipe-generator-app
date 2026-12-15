// Favorite restaurants, coffee shops and bakeries: what "Get copycat ideas" asks for.
// A bakery's copycats are its treats, so its ideas open on Tonight at Dessert;
// a restaurant's follow the time of day like any other ideas.

import type { Recipe } from './types';
import { isFavoriteRestaurant } from './matcher';
import { isDessert } from './recipeTypes';

const BAKERY_WORDS =
  /\b(bakery|bakeries|bakeshop|bake ?shop|bakehouse|patisserie|pâtisserie|boulangerie|donuts?|doughnuts?|cookies?|cupcakes?|cakes?|cheesecakes?|bagels?|pies?|pastry|pastries|creamery|ice cream|gelato|desserts?|sweets)\b/i;

/**
 * A bakery or dessert shop. Its copycats in the app settle it (all sweets: Cinnabon, Crumbl;
 * Starbucks and Panera also have savory ones, so they count as restaurants); otherwise its
 * name does ("Tous les Jours Bakery", "Duck Donuts").
 */
export function isBakery(name: string, recipes: Recipe[]): boolean {
  const own = recipes.filter((r) => r.copycat && isFavoriteRestaurant(r.copycat.restaurant, [name]));
  if (own.length) return own.every((r) => isDessert(r));
  return BAKERY_WORDS.test(name);
}

export interface CopycatIdeasLink {
  /** The request for the AI, as Tonight's "Anything else?" box would send it. */
  ask: string;
  /** How many things it may buy. */
  buy: string;
  /** Opens Tonight at this meal: a bakery's treats are desserts. */
  meal?: 'dessert';
}

/** Tonight's link behind "Get copycat ideas" for one favorite. */
export function copycatIdeasLink(name: string, recipes: Recipe[]): CopycatIdeasLink {
  return isBakery(name, recipes)
    ? { ask: `Cheaper home versions of popular baked goods and treats from ${name}`, buy: '3', meal: 'dessert' }
    : { ask: `Cheaper home versions of popular dishes from ${name}`, buy: '3' };
}
