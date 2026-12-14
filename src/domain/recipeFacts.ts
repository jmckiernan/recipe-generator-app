// Per-recipe answers the matcher and the week planner ask for again and again:
// the wait it needs, which kinds of dish it is, whether it breaks an allergy,
// which ingredients count, whether it's spicy, its main protein. None of these
// depend on your food, so each is worked out once per recipe and kept.
//
// Keyed by the recipe object (a WeakMap, like domain/search), so recipes the app
// no longer holds are forgotten. Recipe objects from the app's state are never
// changed in place; a changed recipe is a new object and gets fresh answers.
// The plain functions (waitAhead, violatesAllergies...) stay uncached for
// anything else, like a recipe being edited.

import type { Recipe } from './types';
import { readyMinutes, waitAhead, type WaitAhead } from './waitTime';
import { violatesAllergies, recipeHasFood, isSpicy } from './taste';
import { matchesTypesWith, RECIPE_TYPES, type RecipeTypeId } from './recipeTypes';
import { ingredientMatches } from './normalize';
import { recipeMacros, type Macros } from './nutrition';

interface Facts {
  wait?: WaitAhead | null;
  ready?: number;
  types?: Map<RecipeTypeId, boolean>;
  spicy?: boolean;
  protein?: string | null;
  macros?: Macros;
  /** By allergy list. */
  allergy?: Map<string, boolean>;
  /** By staples list. */
  counted?: Map<string, readonly string[]>;
  /** By food (household dislikes). */
  hasFood?: Map<string, boolean>;
}

const facts = new WeakMap<Recipe, Facts>();

function of(r: Recipe): Facts {
  let f = facts.get(r);
  if (!f) facts.set(r, (f = {}));
  return f;
}

/** A list as one cache key ("\u0001" never appears in a food name). */
export const listKey = (xs: readonly string[]): string => xs.join('\u0001');

/** waitAhead(), once per recipe. */
export function recipeWait(r: Recipe): WaitAhead | null {
  const f = of(r);
  if (f.wait === undefined) f.wait = waitAhead(r);
  return f.wait;
}

/** readyMinutes(), once per recipe. */
export function recipeReady(r: Recipe): number {
  const f = of(r);
  if (f.ready === undefined) f.ready = readyMinutes(r);
  return f.ready;
}

const TYPE_TESTS = new Map(RECIPE_TYPES.map((t) => [t.id, t.test]));

/** matchesTypes(), with each type's test run once per recipe. */
export function recipeMatchesTypes(r: Recipe, ids: RecipeTypeId[] | undefined): boolean {
  if (!ids?.length) return true;
  const f = of(r);
  const known = (f.types ??= new Map());
  return matchesTypesWith(ids, (id) => {
    let v = known.get(id);
    if (v === undefined) known.set(id, (v = TYPE_TESTS.get(id)!(r)));
    return v;
  });
}

/** violatesAllergies(), once per recipe and allergy list. */
export function recipeViolates(r: Recipe, allergies: string[], key = listKey(allergies)): boolean {
  if (allergies.length === 0) return false;
  const m = (of(r).allergy ??= new Map());
  let v = m.get(key);
  if (v === undefined) m.set(key, (v = violatesAllergies(r, allergies)));
  return v;
}

/** Is this name one of the staples? Per staples list and name. */
const stapleCache = new Map<string, Map<string, boolean>>();
export function isStapleCached(name: string, staples: string[], key = listKey(staples)): boolean {
  let m = stapleCache.get(key);
  if (!m) {
    if (stapleCache.size > 20) stapleCache.clear();
    stapleCache.set(key, (m = new Map()));
  }
  let v = m.get(name);
  if (v === undefined) {
    v = staples.some((s) => ingredientMatches(s, name) || ingredientMatches(name, s));
    m.set(name, v);
  }
  return v;
}

/** countedIngredients(), once per recipe and staples list. Read-only. */
export function recipeCounted(r: Recipe, staples: string[], key = listKey(staples)): readonly string[] {
  const m = (of(r).counted ??= new Map());
  let v = m.get(key);
  if (!v) {
    v = r.ingredients.filter((i) => !i.optional && !isStapleCached(i.name, staples, key)).map((i) => i.name);
    m.set(key, v);
  }
  return v;
}

/** recipeMacros(): real nutrition or the estimate, once per recipe. */
export function recipeMacrosCached(r: Recipe): Macros {
  const f = of(r);
  return (f.macros ??= recipeMacros(r));
}

/** isSpicy(), once per recipe. */
export function recipeSpicy(r: Recipe): boolean {
  const f = of(r);
  if (f.spicy === undefined) f.spicy = isSpicy(r);
  return f.spicy;
}

/** recipeHasFood(), once per recipe and food. */
export function recipeHas(r: Recipe, food: string): boolean {
  const m = (of(r).hasFood ??= new Map());
  let v = m.get(food);
  if (v === undefined) m.set(food, (v = recipeHasFood(r, food)));
  return v;
}

const MAIN_PROTEINS = ['chicken', 'beef', 'turkey', 'pork', 'sausage', 'shrimp', 'salmon', 'tofu', 'egg', 'bean'];

/** The dish's main protein ("chicken", "beef"...), for variety in plans. */
export function mainProtein(r: Recipe): string | undefined {
  for (const ing of r.ingredients) {
    const p = MAIN_PROTEINS.find((m) => ingredientMatches(ing.name, m));
    if (p && !ing.optional) return p;
  }
  return undefined;
}

/** mainProtein(), once per recipe. */
export function recipeProtein(r: Recipe): string | undefined {
  const f = of(r);
  if (f.protein === undefined) f.protein = mainProtein(r) ?? null;
  return f.protein ?? undefined;
}
