// Meal prep / batch cooking for the week (feature #13).
// Greedy planner: pick recipes one at a time, "cook" each against a simulated
// inventory, then pick the next, so the plan never double-counts food.
//
// The dishes come from the Meal prep collection (domain/mealPrepCollection): dishes
// that keep and reheat well, plus any you added, minus any you took out. The ones you
// added come up a little sooner.
//
// "Make-ahead treat" (off unless asked for) adds one dessert or sweet bake to the prep:
// picked after the dishes, from the food they leave, so it never takes a dish's eggs.
// Only treats that last as long as the prep do: the dishes keep 4 days in the fridge,
// so cookies (5 days on the counter) and brownies (4) qualify as they are, and muffins
// (3) qualify with "freeze half and thaw it midweek". Cream pies and puddings, which
// neither last nor freeze, don't; nor do treats made to eat at once (sundaes, mug cakes).

import type { InventoryItem, Profile, Rating, Recipe, Suggestion } from './types';
import { changesForCooking } from './inventory';
import { suggest } from './matcher';
import { coreName } from './normalize';
import { mainProtein, recipeMatchesTypes, recipeProtein } from './recipeFacts';
import { bakeKeeping, type Keeping, type KeepKind } from './bakeKeeping';
import { shelfDays } from './shelfLife';

export interface MealPrepOptions {
  /** How many different dishes to prep. */
  dishes: number;
  /** Missing ingredients allowed per dish. */
  canBuy: number;
  /** Batch size for each dish: 1 = single, 2 = double, 3 = triple... */
  batches: number;
  /** Add one make-ahead dessert or sweet bake for the week. */
  treat?: boolean;
  /** Treats swapped away: don't pick these again. */
  skipTreats?: string[];
  /**
   * The dishes to pick from: the Meal prep collection. Without it, any main dish in
   * `recipes` (sandwiches and other assemblies don't prep well, so they're left out).
   */
  pool?: Recipe[];
  /** Recipes you added to Meal prep yourself: picked a little sooner than the app's picks. */
  added?: ReadonlySet<string>;
}

/** The make-ahead treat and how it lasts the week. */
export interface PrepTreat {
  pick: Suggestion;
  keeping: Keeping;
  /** It doesn't keep as long as the dishes: freeze half on prep day and thaw it midweek. */
  freezeHalf: boolean;
}

export interface MealPrepPlan {
  picks: Suggestion[];
  shopping: string[];
  usesExpiring: string[];
  totalServings: number;
  /** Order to start cooking: longest first, so everything finishes together. */
  order: string[];
  /** The make-ahead treat, when asked for and one fits. */
  treat?: PrepTreat;
}

export { mainProtein };

/** Days the prepped dishes keep: leftovers, in the fridge. The treat should last as long. */
export const PREP_DAYS = shelfDays('leftovers', 'fridge');

/** Made to eat at once, not to keep for the week. */
const EAT_AT_ONCE =
  /\b(sundaes?|floats?|affogatos?|milk ?shakes?|shakes?|smoothies?|mug|s'?mores|fondue|flamb[eé]e?d?|banana splits?|lava|molten|souffl[eé]s?|baked alaska|skillet)\b/i;

/** A topping, not a treat on its own: "Salted caramel sauce", "Lemon curd" (but "Poached pears in syrup" is a treat). */
const TOPPING = /\b(sauces?|curds?|compotes?|ganache|glazes?|frostings?|icings?|syrups?|whipped cream|dulce de leche|jams?|spreads?|dips?)$/;
const what = (title: string) =>
  title
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .split(/\s+(?:with|in|from|for)\s+|:/)[0]
    .trim();

/** A batch for the week, not one mug cake: treats known to make fewer than 4 don't count. */
const MIN_TREAT_SERVINGS = 4;

/** Made from a leftover (its first ingredient): a treat only when you have that leftover. */
const isRemix = (r: Recipe) => r.tags.includes('remix') || r.tags.includes('leftovers');
const needsItsLeftover = (s: Suggestion) => {
  const leftover = s.recipe.ingredients[0]?.name;
  return !!leftover && isRemix(s.recipe) && s.missing.some((m) => coreName(m) === coreName(leftover));
};

/** Treats that pack in a lunch or a bag: ranked a little higher. */
const PORTABLE: KeepKind[] = ['cookies', 'crispCookies', 'brownies', 'chilledBars', 'muffins', 'quickBread', 'scones', 'candy', 'truffles'];

/**
 * How a treat lasts the prep: as it is, or with half frozen on prep day. Undefined when
 * it isn't a dessert or sweet bake, is made to eat at once, or neither lasts nor freezes.
 */
export function prepKeeping(r: Recipe): { keeping: Keeping; freezeHalf: boolean } | undefined {
  if (!recipeMatchesTypes(r, ['dessert'])) return undefined;
  if (EAT_AT_ONCE.test(r.title) || TOPPING.test(what(r.title))) return undefined;
  if (r.servings !== undefined && r.servings < MIN_TREAT_SERVINGS) return undefined;
  const keeping = bakeKeeping(r);
  if (!keeping) return undefined;
  if (keeping.where === 'freezer' || keeping.days >= PREP_DAYS) return { keeping, freezeHalf: false };
  if (keeping.freezerDays > 0) return { keeping, freezeHalf: true };
  return undefined;
}

/** The best make-ahead treat from what's left after the dishes. */
function pickTreat(
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Profile,
  ratings: Rating[],
  canBuy: number,
  skip: Set<string>,
  today: Date,
): PrepTreat | undefined {
  let best: { treat: PrepTreat; score: number } | undefined;
  const pool = recipes.filter((r) => !skip.has(r.id));
  for (const s of suggest(pool, inventory, profile, ratings, { canBuy, meal: 'dessert' }, today)) {
    const k = prepKeeping(s.recipe);
    // No buying a cake to make leftover-cake truffles.
    if (!k || needsItsLeftover(s)) continue;
    let score = s.score;
    if (PORTABLE.includes(k.keeping.kind)) score += 4;
    if (s.recipe.tags.includes('make-ahead') || s.recipe.tags.includes('meal-prep')) score += 4;
    if (k.freezeHalf) score -= 3; // one that lasts as it is is less work
    if (!best || score > best.score) best = { treat: { pick: s, ...k }, score };
  }
  return best?.treat;
}

export function planMealPrep(
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Profile,
  ratings: Rating[],
  opts: MealPrepOptions,
  today: Date = new Date(),
): MealPrepPlan {
  // Desserts are the treat's, not a dish. Without a collection: assemblies (sandwiches)
  // don't prep well, so they're out. In the collection, whatever you added counts.
  const pool = (opts.pool ?? recipes.filter((r) => r.kind === 'recipe')).filter((r) => !recipeMatchesTypes(r, ['dessert']));
  let inv = inventory.map((i) => ({ ...i }));
  const picks: Suggestion[] = [];
  const usedProteins = new Set<string>();
  const usedCuisines = new Set<string>();

  for (let n = 0; n < opts.dishes; n++) {
    const ranked = suggest(pool, inv, profile, ratings, { canBuy: opts.canBuy }, today)
      .filter((s) => !picks.some((p) => p.recipe.id === s.recipe.id))
      .map((s) => {
        let bonus = 0;
        if (s.recipe.tags.includes('meal-prep')) bonus += 8;
        if (opts.added?.has(s.recipe.id)) bonus += 6;
        const p = recipeProtein(s.recipe);
        if (p && usedProteins.has(p)) bonus -= 10; // variety: not chicken three ways
        if (s.recipe.cuisine && usedCuisines.has(s.recipe.cuisine)) bonus -= 4;
        return { s, score: s.score + bonus };
      })
      .sort((a, b) => b.score - a.score);
    const best = ranked[0]?.s;
    if (!best) break;
    picks.push(best);
    const p = recipeProtein(best.recipe);
    if (p) usedProteins.add(p);
    if (best.recipe.cuisine) usedCuisines.add(best.recipe.cuisine);

    // Simulate cooking it (every batch) so the next pick sees what's left.
    const changes = changesForCooking(inv, best.recipe, profile.staples, today, Math.max(1, opts.batches));
    inv = inv
      .map((i) => {
        const c = changes.find((x) => x.id === i.id);
        if (!c) return i;
        return c.kind === 'remove' ? null : { ...i, count: c.count, qtyLevel: c.qtyLevel };
      })
      .filter((i): i is InventoryItem => i !== null);
  }

  // The treat, one batch, from what the dishes leave.
  const skip = new Set([...(opts.skipTreats ?? []), ...picks.map((p) => p.recipe.id)]);
  const treat = opts.treat && picks.length ? pickTreat(recipes, inv, profile, ratings, opts.canBuy, skip, today) : undefined;
  const cooked = treat ? [...picks, treat.pick] : picks;

  const shopping: string[] = [];
  for (const p of cooked) {
    for (const m of p.missing) if (!shopping.some((s) => coreName(s) === coreName(m))) shopping.push(m);
  }
  const usesExpiring = Array.from(new Set(cooked.flatMap((p) => p.usesExpiring)));
  const totalServings = picks.reduce((sum, p) => sum + (p.recipe.servings ?? 2) * Math.max(1, opts.batches), 0);
  const order = cooked
    .slice()
    .sort((a, b) => b.recipe.minutes - a.recipe.minutes)
    .map((p) => p.recipe.title);

  return { picks, shopping, usesExpiring, totalServings, order, ...(treat ? { treat } : {}) };
}
