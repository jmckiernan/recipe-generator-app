// The heart of the "Tonight" screen: rank recipes by what you have,
// what's about to expire, and what you like. Fully deterministic and offline.

import type { Filters, InventoryItem, Profile, Rating, Recipe, Suggestion } from './types';
import { daysUntil } from './shelfLife';
import { buildTaste, tableNotes, tasteScore } from './taste';
import { itemFinder } from './inventory';
import { budgetModeOn, budgetPenalty } from './budget';
import { proteinBoost, proteinFirstOn } from './protein';
import { startDayBefore, waitPhrase } from './waitTime';
import {
  isStapleCached,
  listKey,
  recipeCounted,
  recipeMatchesTypes,
  recipeReady,
  recipeViolates,
  recipeWait,
} from './recipeFacts';
import { getLanguage, joinList, t as tr } from '../i18n';

export function isStaple(name: string, staples: string[]): boolean {
  return isStapleCached(name, staples);
}

/** Ingredients that "count" toward the 2- or 3-ingredient limit: non-staple, non-optional. */
export function countedIngredients(recipe: Recipe, staples: string[]): string[] {
  return [...recipeCounted(recipe, staples)];
}

export function expiringItems(
  inventory: InventoryItem[],
  warnDays: number,
  today: Date = new Date(),
): InventoryItem[] {
  return inventory
    .filter((i) => {
      const d = daysUntil(i.expiresAt, today);
      // "Use soon" (e.g. freezer burn) counts as expiring whatever the date says.
      return (d >= 0 && d <= warnDays) || (!!i.useSoon && d >= 0);
    })
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
}

export function suggest(
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Profile,
  ratings: Rating[],
  filters: Filters,
  today: Date = new Date(),
): Suggestion[] {
  const taste = buildTaste(profile, ratings);
  const warn = profile.expiryWarnDays;
  const out: Suggestion[] = [];
  // Work done once per call, not once per recipe: the fridge sorted and searched by
  // name (each name once), the cache keys for allergies and staples, budget mode.
  // Per-recipe answers (waits, types, allergens, counted ingredients) are cached in recipeFacts.
  const findItem = itemFinder(inventory, today);
  const daysLeft = new Map<InventoryItem, number>();
  const daysOf = (item: InventoryItem) => {
    let d = daysLeft.get(item);
    if (d === undefined) daysLeft.set(item, (d = daysUntil(item.expiresAt, today)));
    return d;
  };
  const allergyKey = listKey(profile.allergies);
  const stapleKey = listKey(profile.staples);
  const budget = budgetModeOn(profile);
  const protein = proteinFirstOn(profile);

  for (const recipe of recipes) {
    // Hard filters first.
    if (recipeViolates(recipe, profile.allergies, allergyKey)) continue;
    // The time filter counts long waits (a 10-minute Creami pint still freezes 24 hours).
    if (filters.maxMinutes !== undefined && recipeReady(recipe) > filters.maxMinutes) continue;
    // The meal (Breakfast / Lunch / Dinner) is a recipe type too, so its test is cached the same way.
    if (filters.meal && !recipeMatchesTypes(recipe, [filters.meal])) continue;
    if (!recipeMatchesTypes(recipe, filters.types)) continue;
    const counted = recipeCounted(recipe, profile.staples, stapleKey);
    if (filters.maxIngredients !== undefined && counted.length > filters.maxIngredients) continue;

    const have: string[] = [];
    const missing: string[] = [];
    const usesExpiring: string[] = [];
    let urgency = 0;
    let usesPartial: string | undefined;

    for (const name of counted) {
      const item = findItem(name);
      if (!item) {
        missing.push(name);
        continue;
      }
      have.push(name);
      const d = item.useSoon ? Math.min(daysOf(item), 1) : daysOf(item);
      if (d <= warn) {
        usesExpiring.push(item.name);
        // Expires today = biggest boost.
        urgency += (warn + 1 - d) * 3;
      }
      if (item.qtyLevel !== 'full' && !usesPartial) usesPartial = item.name;
    }

    if (missing.length > filters.canBuy) continue;
    if (filters.exactBuy && missing.length !== filters.canBuy) continue;
    // Need at least one thing from the fridge, or it's just a shopping trip.
    if (have.length === 0) continue;

    const wait = recipeWait(recipe);

    const t = tasteScore(recipe, taste);
    const copycatFav = !!recipe.copycat && isFavoriteRestaurant(recipe.copycat.restaurant, profile.favoriteRestaurants);
    const reasons: string[] = [];
    if (copycatFav && recipe.copycat) {
      reasons.push(
        // "your Cheesecake Factory order", not "your The Cheesecake Factory order".
        tr('tonight.reasons.copycat', { restaurant: recipe.copycat.restaurant.replace(/^the\s+/i, ''), savings: recipe.copycat.savingsPerServing }),
      );
    }
    if (usesExpiring.length) reasons.push(tr('tonight.reasons.usesUp', { items: listify(usesExpiring), count: usesExpiring.length }));
    if (usesPartial) reasons.push(tr('tonight.reasons.finishes', { item: usesPartial }));
    if (missing.length === 0) reasons.push(tr('tonight.reasons.haveEverything'));
    else reasons.push(tr('tonight.reasons.justGrab', { items: listify(missing) }));
    if (t >= 2) reasons.push(tr('tonight.reasons.matchesTaste'));
    if (wait)
      reasons.push(
        startDayBefore(wait)
          ? tr('tonight.reasons.startDayBefore', { wait: waitPhrase(wait) })
          : tr('tonight.reasons.planAhead', { wait: waitPhrase(wait) }),
      );
    else if (recipe.minutes > 0 && recipe.minutes <= 15) reasons.push(tr('tonight.reasons.readyIn', { count: recipe.minutes }));
    // Dislikes and spice of whoever you're cooking for: ranked lower (in tasteScore), never hidden.
    reasons.push(...tableNotes(recipe, profile.cookingForPrefs));

    const score =
      20 +
      urgency +
      (usesPartial ? 4 : 0) +
      t * 2 +
      (copycatFav ? 8 : 0) -
      missing.length * 6 +
      have.length * 1.5 -
      recipe.minutes / 15 -
      // Not ready tonight: a wait of hours, or one you'd have to start yesterday, goes lower.
      (wait ? (startDayBefore(wait) ? 12 : 3 + wait.hours * 2) : 0) -
      // Budget mode: what you'd still have to buy lowers the score (food you have is free).
      (budget ? budgetPenalty(recipe, missing) : 0) +
      // Protein first: more protein a serving, higher (capped, so food about to expire still comes first).
      (protein ? proteinBoost(recipe) : 0);

    out.push({ recipe, have, missing, usesExpiring, score, reasons });
  }

  return out.sort((a, b) => b.score - a.score);
}

/**
 * "Buy X to unlock N recipes": the shopping ingredients that would open up the
 * most recipes you can't currently make.
 */
export function unlockSuggestions(
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Profile,
  today: Date = new Date(),
): { ingredient: string; unlocks: string[] }[] {
  const counts = new Map<string, Set<string>>();
  const findItem = itemFinder(inventory, today);
  const allergyKey = listKey(profile.allergies);
  const stapleKey = listKey(profile.staples);
  for (const r of recipes) {
    if (recipeViolates(r, profile.allergies, allergyKey)) continue;
    const counted = recipeCounted(r, profile.staples, stapleKey);
    const missing = counted.filter((n) => !findItem(n));
    if (missing.length !== 1 || counted.length === 1) continue;
    const key = missing[0];
    if (!counts.has(key)) counts.set(key, new Set());
    counts.get(key)!.add(r.title);
  }
  return [...counts.entries()]
    .map(([ingredient, s]) => ({ ingredient, unlocks: [...s] }))
    .sort((a, b) => b.unlocks.length - a.unlocks.length);
}

/** Loose match so "chipotle", "Chipotle Mexican Grill", and "chick fil a" all work. */
export function isFavoriteRestaurant(restaurant: string, favorites: string[]): boolean {
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z]/g, '');
  const r = norm(restaurant);
  return favorites.some((f) => {
    const n = norm(f);
    return n.length >= 3 && (r.includes(n) || n.includes(r));
  });
}

function listify(xs: string[]): string {
  if (getLanguage() !== 'en') return joinList(xs);
  if (xs.length <= 1) return xs[0] ?? '';
  if (xs.length === 2) return `${xs[0]} and ${xs[1]}`;
  return `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`;
}
