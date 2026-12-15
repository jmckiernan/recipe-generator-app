// The Meal prep collection: dishes that are good to cook in big batches and eat from
// all week (soups, stews, chili, curries, casseroles, egg bites, burritos, grain salads).
// Meal prep (app/meal-prep) plans its dishes from it, and it's on Collections with yours.
//
// It starts as a rule over the recipes, like the built-in collections, so new bank
// recipes land in it by themselves. Unlike them, you can change it: add any recipe, or
// take out one you don't want. Only those changes are stored (db/mealPrepCollection):
// a recipe you added, or one of the app's picks you took out.
//
// Allergies: the app's picks with an allergen for whoever you're cooking for are left
// out, as on the built-in collections. One you added yourself stays, last, and says so,
// as in your own collections; the plan never picks it.

import type { InventoryItem, Recipe } from './types';
import { expiringItems } from './matcher';
import { isBaking, isBreakfast, isDessert } from './recipeTypes';
import { recipeViolates } from './recipeFacts';
import { sortByTable, entryFor, type Collection, type CollectionEntry } from './collections';
import type { TablePrefs } from './household';
import { t } from '../i18n';

/** The collection's id, on Collections (?c=meal-prep) and where recipes are added to it. */
export const MEAL_PREP_ID = 'meal-prep';
export const MEAL_PREP_ICON = '🥡';

/** Your change to one recipe: added (in) or one of the app's picks taken out (out). */
export interface MealPrepChoice {
  recipeId: string;
  in: boolean;
}

const has = (r: Recipe, ...tags: string[]) => r.tags.some((x) => tags.includes(x.toLowerCase()));
/** The dish itself: "Red-red (black-eyed pea stew with fried plantains)" is a stew, not fried. */
const dishName = (title: string) =>
  title
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .split(/\s+(?:with|in|on|over|and)\s+/)[0]
    .trim();

/** Dishes that keep for days and reheat well, by name. */
const BATCH_DISH =
  /\b(soups?|stews?|chowders?|bisques?|gumbo|chil(?:i|li|e)|curry|curries|dal|dahl|daal|casseroles?|lasagnas?|bakes?|enchiladas?|ragu|bolognese|braised?|pot roast|pulled (?:pork|chicken|beef)|carnitas|barbacoa|meatballs?|meatloaf|egg (?:bites|muffins|cups)|burritos?|burrito bowls?|grain bowls?|overnight oats|baked oat(?:s|meal)|frittatas?|stratas?|quiches?|fried rice|jambalaya|goulash|tagine|ratatouille|stuffed (?:peppers|shells)|shepherd'?s pie|cottage pie|pot pie|chana|tikka masala|korma|biryani|paprikash|stroganoff|dirty rice|(?:with|and|over) rice|rice and beans|(?:rice|grain|power|protein|burrito|meal[- ]prep) bowls?)\b/;
/** Chili as a flavor, not the dish: "sweet chili tofu", "chili garlic sauce", "chilli paneer". */
const CHILI_FLAVOR = /\b(?:sweet chil(?:i|li)|chil(?:i|li|e) (?:crisp|oil|flakes|powder|sauce|lime|garlic|paneer|cheese|crunch|mayo|lemon|honey|glaze|dogs?))\b/g;
/** Fish and shellfish dishes that don't reheat well, unless they're a soup, stew, curry or cold salad. */
const DELICATE_FISH =
  /\b(shrimp|prawns?|scallops?|salmon|cod|halibut|tilapia|trout|sea bass|branzino|snapper|mahi|swordfish|fish fillets?|tuna steaks?|seared tuna|crab legs|lobster)\b/;
const FISH_KEEPS = /\b(soups?|stews?|chowders?|bisques?|gumbo|curry|curries|jambalaya|salad|cakes?)\b/;
/** Made to eat at once (crisp, fried, raw, risotto), whatever else the name says. Read in the dish's own name. */
const EAT_FRESH =
  /\b(crispy|crisp|tempura|fritters?|fried (?!rice)|fries|nachos|sushi|poke|ceviche|carpaccio|tartare|souffl[eé]s?|smoothies?|shakes?|pizzas?|hot dogs?|dogs|grilled cheese|mussels|clams? (?!chowder)|baked eggs|shakshuka|risotto|ramen upgrade)\b/;
/** One serving at a time, anywhere in the name ("Egg fried rice in a mug"). */
const ONE_AT_A_TIME = /\b(in a mug|mug)\b/;

/**
 * A dish that's good to cook in a big batch and eat from over the next few days.
 * A meal, not a dessert, side or snack; then either the recipe says so (tagged
 * meal-prep or make-ahead) or it's the kind of dish that keeps and reheats (soup,
 * stew, casserole, chili, curry, egg bites, burritos...). Sandwiches and other
 * assemblies are made fresh.
 */
export function isBatchFriendly(r: Recipe): boolean {
  let v = batchFriendly.get(r);
  if (v === undefined) batchFriendly.set(r, (v = testBatchFriendly(r)));
  return v;
}

/** Worked out once per recipe object (recipes from the app's state are never changed in place). */
const batchFriendly = new WeakMap<Recipe, boolean>();

function testBatchFriendly(r: Recipe): boolean {
  if (r.kind !== 'recipe') return false;
  if (isDessert(r)) return false;
  // Muffins, biscuits and stratas for breakfast count; loaves and rolls are bakes.
  if (isBaking(r) && !isBreakfast(r)) return false;
  // A side or a snack isn't a meal on its own, unless it's also tagged as one.
  if (has(r, 'side', 'snack') && !has(r, 'breakfast', 'brunch', 'lunch', 'dinner')) return false;
  if (has(r, 'meal-prep')) return true;
  // Made from a leftover ("Leftover pasta bake"): that's using up, not cooking ahead.
  if (has(r, 'remix', 'leftovers')) return false;
  const title = r.title.toLowerCase();
  if (EAT_FRESH.test(dishName(r.title)) || ONE_AT_A_TIME.test(title)) return false;
  if (DELICATE_FISH.test(title) && !FISH_KEEPS.test(title)) return false;
  if (has(r, 'make-ahead')) return true;
  if (has(r, 'soup', 'stew', 'casserole', 'chili', 'curry', 'bowl')) return true;
  // One-pot dinners for four or more keep well (one-pot pasta for two doesn't need a prep day).
  if (has(r, 'one-pot') && (r.servings ?? 0) >= 4) return true;
  return BATCH_DISH.test(title.replace(CHILI_FLAVOR, ' '));
}

export interface MealPrepInput {
  /** Main recipes (saved, bank, built-in), as in the app's allRecipes. */
  recipes: Recipe[];
  /** Your changes, newest first. */
  choices: MealPrepChoice[];
  /** A recipe by id (state's findRecipe), for ones you added that aren't in `recipes`. */
  findRecipe: (id: string) => Recipe | undefined;
  inventory: InventoryItem[];
  staples: string[];
  /** Allergies of whoever you're cooking for (planningProfile.allergies). */
  allergies: string[];
  expiryWarnDays: number;
  /** Dislikes and spice preferences of whoever you're cooking for: those recipes go later, never away. */
  tablePrefs?: TablePrefs;
  today?: Date;
}

/** The app's picks that count right now: batch-friendly, with nothing you're allergic to. */
export function appPicks(r: Recipe, allergies: string[]): boolean {
  return isBatchFriendly(r) && !recipeViolates(r, allergies);
}

/**
 * Whether a recipe is in the collection: you added it, or it's one of the app's picks
 * you haven't taken out.
 */
export function inMealPrep(r: Recipe, choices: Map<string, boolean>, allergies: string[]): boolean {
  const mine = choices.get(r.id);
  if (mine !== undefined) return mine;
  return appPicks(r, allergies);
}

/**
 * What to store when a recipe goes in or out, so only changes from the app's picks are
 * kept: putting back an app pick you took out, or taking out one you added, just
 * forgets your change. 'in' and 'out' store one.
 */
export function mealPrepChange(r: Recipe, on: boolean, allergies: string[]): 'in' | 'out' | 'forget' {
  const byApp = appPicks(r, allergies);
  if (on) return byApp ? 'forget' : 'in';
  return byApp ? 'out' : 'forget';
}

/**
 * The collection in the shape Collections shows: the recipes you added (newest first),
 * then the app's picks, minus the ones you took out. Recipes with an allergen you added
 * go last and say so; an app pick with one is left out.
 */
export function buildMealPrepCollection(input: MealPrepInput): Collection {
  const today = input.today ?? new Date();
  const expiring = expiringItems(input.inventory, input.expiryWarnDays, today);
  const byId = new Map(input.choices.map((c) => [c.recipeId, c.in]));
  const seen = new Set<string>();
  const safe: CollectionEntry[] = [];
  const unsafe: CollectionEntry[] = [];
  const add = (r: Recipe) => {
    if (seen.has(r.id)) return;
    seen.add(r.id);
    const entry = entryFor(r, input.inventory, input.staples, expiring, today);
    if (recipeViolates(r, input.allergies)) unsafe.push({ ...entry, canMake: false, unsafe: true });
    else safe.push(entry);
  };
  for (const c of input.choices) {
    if (!c.in) continue;
    const r = input.findRecipe(c.recipeId);
    if (r) add(r);
  }
  const picks = input.recipes.filter((r) => !byId.has(r.id) && appPicks(r, input.allergies));
  for (const r of input.tablePrefs ? sortByTable(picks, input.tablePrefs) : picks) add(r);
  const entries = [...safe, ...unsafe];
  return {
    id: MEAL_PREP_ID,
    title: t('library.mealPrepCollection.title'),
    blurb: t('library.mealPrepCollection.blurb'),
    icon: MEAL_PREP_ICON,
    entries,
    canMakeNow: entries.filter((e) => e.canMake).length,
    mine: true,
    mealPrep: true,
  };
}

/** The ids of the recipes you added yourself (not the app's picks). */
export function addedByYou(choices: MealPrepChoice[]): Set<string> {
  return new Set(choices.filter((c) => c.in).map((c) => c.recipeId));
}
