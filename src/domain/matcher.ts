// The heart of the "Tonight" screen: rank recipes by what you have,
// what's about to expire, and what you like. Fully deterministic and offline.

import type { Filters, InventoryItem, Profile, Rating, Recipe, Suggestion } from './types';
import { ingredientMatches } from './normalize';
import { daysUntil } from './shelfLife';
import { buildTaste, tableNotes, tasteScore, violatesAllergies } from './taste';
import { findItemFor } from './inventory';
import { matchesTypes } from './recipeTypes';
import { budgetModeOn, budgetPenalty } from './budget';
import { readyMinutes, startDayBefore, waitAhead, waitPhrase } from './waitTime';
import { getLanguage, joinList, t as tr } from '../i18n';

export function isStaple(name: string, staples: string[]): boolean {
  let answers = stapleAnswers.get(staples);
  if (!answers) {
    answers = new Map();
    stapleAnswers.set(staples, answers);
  }
  let staple = answers.get(name);
  if (staple === undefined) {
    staple = staples.some((s) => ingredientMatches(s, name) || ingredientMatches(name, s));
    answers.set(name, staple);
  }
  return staple;
}

/**
 * Answers per staples list: every recipe asks about its ingredients, so the same names
 * come up again and again. Staples lists are replaced, never changed in place, so a
 * list's answers hold for as long as it exists.
 */
const stapleAnswers = new WeakMap<readonly string[], Map<string, boolean>>();

/** Ingredients that "count" toward the 2- or 3-ingredient limit: non-staple, non-optional. */
export function countedIngredients(recipe: Recipe, staples: string[]): string[] {
  return recipe.ingredients
    .filter((i) => !i.optional && !isStaple(i.name, staples))
    .map((i) => i.name);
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

  for (const recipe of recipes) {
    // Hard filters first.
    if (violatesAllergies(recipe, profile.allergies)) continue;
    // The time filter counts long waits (a 10-minute Creami pint still freezes 24 hours).
    const wait = waitAhead(recipe);
    if (filters.maxMinutes !== undefined && readyMinutes(recipe) > filters.maxMinutes) continue;
    if (!matchesTypes(recipe, filters.types)) continue;
    const counted = countedIngredients(recipe, profile.staples);
    if (filters.maxIngredients !== undefined && counted.length > filters.maxIngredients) continue;

    const have: string[] = [];
    const missing: string[] = [];
    const usesExpiring: string[] = [];
    let urgency = 0;
    let usesPartial: string | undefined;

    for (const name of counted) {
      const item = findItemFor(inventory, name, today);
      if (!item) {
        missing.push(name);
        continue;
      }
      have.push(name);
      const d = item.useSoon ? Math.min(daysUntil(item.expiresAt, today), 1) : daysUntil(item.expiresAt, today);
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

    const t = tasteScore(recipe, taste);
    const copycatFav = !!recipe.copycat && isFavoriteRestaurant(recipe.copycat.restaurant, profile.favoriteRestaurants);
    const reasons: string[] = [];
    if (copycatFav && recipe.copycat) {
      reasons.push(
        tr('tonight.reasons.copycat', { restaurant: recipe.copycat.restaurant, savings: recipe.copycat.savingsPerServing }),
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
      (budgetModeOn(profile) ? budgetPenalty(recipe, missing) : 0);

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
  for (const r of recipes) {
    if (violatesAllergies(r, profile.allergies)) continue;
    const counted = countedIngredients(r, profile.staples);
    const missing = counted.filter((n) => !findItemFor(inventory, n, today));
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
