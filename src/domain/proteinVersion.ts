// The "High protein" version of any recipe, beside Lighter / Classic / Hearty.
// Rule-based and offline like the others. In order, until a serving reaches the
// protein bar (30 g, 25 g at breakfast) or gains enough to be worth it:
//   1. half again as much of the dish's own protein ("1 lb chicken" → "1½ lb");
//   2. swaps that add protein without much else (Greek yogurt for sour cream or
//      mayo, chickpea pasta for pasta);
//   3. add-ins that suit the dish (egg whites or cottage cheese in eggs, Greek
//      yogurt or protein powder in oats, plant protein powder with a dairy allergy,
//      an egg on a bowl, edamame in a stir-fry, beans in a soup, chili or taco filling).
// Like Lighter, it never adds an allergen or a food you dislike, and never sends you
// shopping just for a swap: when you have the original but not the swap, it's a tip.
// Bank dishes with a curated high-protein version show that one instead.

import type { Recipe, RecipeIngredient } from './types';
import { coreName, ingredientMatches } from './normalize';
import { addMacros, estimateMacros, ingredientServing, macroKey, niceNumber, recipeMacros, scaleAmount, type Macros } from './nutrition';
import { isBreakfast, isSide, proteinBar } from './recipeTypes';
import { t, type TKey } from '../i18n';

/** Least a high-protein version has to add, in grams a serving, to be worth offering. */
export const MIN_PROTEIN_GAIN = 8;

/** Proteins that get "half again as much", checked in the recipe's order. */
const MAIN = ['chicken', 'turkey', 'beef', 'steak', 'pork', 'lamb', 'shrimp', 'salmon', 'fish', 'cod', 'tilapia', 'halibut', 'tuna', 'tofu', 'tempeh', 'lentil', 'bean', 'chickpea', 'edamame'];
/** Never "more of": rich or processed, more fat and salt than protein. Eggs get egg whites instead. */
const NOT_MORE = ['sausage', 'bacon', 'chorizo', 'pepperoni', 'salami', 'ham', 'hot dog', 'kielbasa', 'egg', 'broth', 'stock', 'bouillon', 'sauce', 'paste', 'green bean', 'bean sprout'];

interface Swap {
  from: string;
  to: string;
  note: TKey;
}

const SWAPS: Swap[] = [
  { from: 'sour cream', to: 'greek yogurt', note: 'plan.variants.swaps.sourCream' },
  { from: 'mayo', to: 'greek yogurt', note: 'plan.variants.swaps.mayo' },
  { from: 'mayonnaise', to: 'greek yogurt', note: 'plan.variants.swaps.mayo' },
  { from: 'yogurt', to: 'greek yogurt', note: 'plan.variants.protein.greekYogurt' },
  { from: 'pasta', to: 'chickpea pasta', note: 'plan.variants.protein.chickpeaPasta' },
  { from: 'spaghetti', to: 'chickpea pasta', note: 'plan.variants.protein.chickpeaPasta' },
  { from: 'penne', to: 'chickpea pasta', note: 'plan.variants.protein.chickpeaPasta' },
  { from: 'rigatoni', to: 'chickpea pasta', note: 'plan.variants.protein.chickpeaPasta' },
  { from: 'macaroni', to: 'chickpea pasta', note: 'plan.variants.protein.chickpeaPasta' },
  { from: 'fusilli', to: 'chickpea pasta', note: 'plan.variants.protein.chickpeaPasta' },
  { from: 'rotini', to: 'chickpea pasta', note: 'plan.variants.protein.chickpeaPasta' },
];

const cups = (n: number) => {
  const q = Math.max(0.25, Math.round(n * 4) / 4);
  return `${niceNumber(q)} ${q > 1 ? 'cups' : 'cup'}`;
};
const cans = (n: number) => {
  const q = Math.max(0.5, Math.round(n * 2) / 2);
  return q > 1 ? `${niceNumber(q)} cans (15 oz each)` : `${niceNumber(q)} can (15 oz)`;
};
const count = (n: number, size = 'large') => `${Math.max(1, Math.round(n))} ${size}`;
const scoops = (n: number) => `${n} ${n === 1 ? 'scoop' : 'scoops'}`;

/** Dishes a scoop of protein powder suits. */
const POWDER_DISH = /\b(oat|oats|oatmeal|smoothie|shake|pancakes?|waffles?|chia|parfait|yogurt bowl|protein balls?|energy bites?)\b/;

interface AddIn {
  name: string;
  /** How much for the recipe's servings. */
  amount: (servings: number) => string;
  note: TKey;
  /** Does it suit the dish? `text` is its title, tags and ingredients, lowercase. */
  fits: (r: Recipe, text: string) => boolean;
}

/** The same food as the nutrition table sees it ("egg white" isn't "egg", "greek yogurt" isn't "yogurt"). */
function sameFood(a: string, b: string): boolean {
  const ka = macroKey(a);
  const kb = macroKey(b);
  return ka && kb ? ka === kb : ingredientMatches(a, b);
}

/** Sweet dishes: no egg on top. */
const SWEET = /\b(yogurt|fruit|berr\w*|granola|oats?|oatmeal|smoothie|parfait|acai|chia|pancakes?|waffles?|banana|peanut butter|honey|jam|chocolate|cinnamon|dessert|cake|cookies?|pudding|french toast)\b/;

const eggDish = (r: Recipe, text: string) =>
  r.ingredients.some((i) => coreName(i.name) === 'egg') && (isBreakfast(r) || /\b(scramble|omelet|omelette|frittata|quiche|egg bite|shakshuka|egg muffin)/.test(text));

const ADD_INS: AddIn[] = [
  { name: 'egg white', amount: (s) => count(2 * s), note: 'plan.variants.protein.eggWhites', fits: eggDish },
  { name: 'cottage cheese', amount: (s) => cups(s / 4), note: 'plan.variants.protein.cottageCheese', fits: eggDish },
  {
    name: 'greek yogurt',
    amount: (s) => cups(s / 2),
    note: 'plan.variants.protein.yogurtIn',
    fits: (_r, x) => /\b(oat|oats|oatmeal|granola|parfait|smoothie|chia|pancake|waffle)\b/.test(x),
  },
  { name: 'protein powder', amount: scoops, note: 'plan.variants.protein.powder', fits: (_r, x) => POWDER_DISH.test(x) },
  // Most protein powder is whey, so with a dairy allergy it's plant protein instead. Only
  // then: to the nutrition table every protein powder is the same food, so once one is
  // in, this one is skipped.
  { name: 'plant protein powder', amount: scoops, note: 'plan.variants.protein.plantPowder', fits: (_r, x) => POWDER_DISH.test(x) },
  {
    name: 'edamame',
    amount: (s) => cups(s / 2),
    note: 'plan.variants.protein.edamame',
    fits: (_r, x) => /\b(stir[- ]fry|lo mein|noodles?|ramen|fried rice|poke|soba|udon|teriyaki|sesame|rice bowl|grain bowl)\b/.test(x),
  },
  {
    name: 'egg',
    amount: (s) => count(s),
    note: 'plan.variants.protein.eggOnTop',
    fits: (r, x) => !eggDish(r, x) && !SWEET.test(x) && /\b(bowl|fried rice|ramen|bibimbap|hash|toast|noodles?|congee)\b/.test(x),
  },
  {
    name: 'white bean',
    amount: (s) => cans(s / 2),
    note: 'plan.variants.protein.whiteBeans',
    fits: (_r, x) => /\b(soup|stew|minestrone|braise|ribollita|chowder)\b/.test(x),
  },
  {
    name: 'black bean',
    amount: (s) => cans(s / 2),
    note: 'plan.variants.protein.blackBeans',
    fits: (_r, x) => /\b(chili|taco|tacos|burrito|quesadilla|nachos?|enchiladas?|fajitas?|tostadas?|taco bowl)\b/.test(x),
  },
  {
    name: 'chickpea',
    amount: (s) => cans(s / 2),
    note: 'plan.variants.protein.chickpeas',
    fits: (_r, x) => /\b(salad|curry|tagine|couscous|pita|wrap|buddha bowl|roasted vegetables?)\b/.test(x),
  },
];

export interface ProteinPlan {
  ingredients: RecipeIngredient[];
  changes: string[];
  /** Protein the ingredient list can't show ("half again as much" with no amount to scale). */
  extra: Macros;
}

/**
 * The changes that make a recipe high protein, worked out on the estimate: the grams
 * a serving would gain are judged the same way whether or not the recipe has real
 * nutrition (makeVariant applies the difference to the real numbers).
 */
export function highProteinPlan(
  recipe: Recipe,
  safe: (ings: RecipeIngredient[]) => boolean,
  have?: (name: string) => boolean,
): ProteinPlan {
  // Sides and desserts aren't meals: no high-protein version.
  if (isSide(recipe)) return { ingredients: recipe.ingredients, changes: [], extra: { kcal: 0, protein: 0, carbs: 0, fat: 0 } };
  const servings = recipe.servings && recipe.servings > 0 ? recipe.servings : 2;
  const start = recipeMacros(recipe).protein;
  const base = estimateMacros(recipe).protein;
  const target = Math.max(proteinBar(recipe), start + MIN_PROTEIN_GAIN, Math.round(start * 1.25));
  let ingredients: RecipeIngredient[] = recipe.ingredients.map((i) => ({ ...i }));
  let extra: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const changes: string[] = [];
  const now = () => start + estimateMacros({ ...recipe, ingredients }).protein + extra.protein - base;
  const done = () => now() >= target;
  const has = (name: string) => ingredients.some((i) => sameFood(i.name, name));

  // 1. Half again as much of the dish's own protein.
  const main = ingredients.findIndex(
    (i) => !i.optional && !i.product && MAIN.some((m) => ingredientMatches(i.name, m)) && !NOT_MORE.some((n) => ingredientMatches(i.name, n)),
  );
  if (main >= 0) {
    const ing = ingredients[main];
    const scaled = ing.amount ? scaleAmount(ing.amount, 1.5) : undefined;
    const before = ingredientServing(ing, recipe.servings).protein;
    const next = { ...ing, amount: scaled ?? ing.amount };
    const after = ingredientServing(next, recipe.servings).protein;
    ingredients = ingredients.map((x, j) => (j === main ? next : x));
    // The amount said how much, and the estimate saw the change. Otherwise count the half extra here.
    if (!(scaled && after > before)) {
      const half = ingredientServing(ing, recipe.servings);
      extra = addMacros(extra, { kcal: half.kcal / 2, protein: half.protein / 2, carbs: half.carbs / 2, fat: half.fat / 2 });
    }
    changes.push(t('plan.variants.protein.more', { name: ing.name }));
  }

  // 2. Swaps that add protein.
  for (const swap of SWAPS) {
    if (done()) break;
    // Not leftovers ("cooked pasta"): they're already made.
    const idx = ingredients.findIndex(
      (i) => !i.product && !/\b(cooked|leftover)\b/.test(i.name) && ingredientMatches(i.name, swap.from) && !sameFood(i.name, swap.to),
    );
    if (idx < 0) continue;
    const original = ingredients[idx];
    if (have && have(original.name) && !have(swap.to)) {
      changes.push(t('plan.variants.swapIn', { to: swap.to }));
      continue;
    }
    const next = ingredients.slice();
    next[idx] = { ...original, name: swap.to };
    if (!safe(next)) continue;
    ingredients = next;
    changes.push(t(swap.note, { name: original.name }));
  }

  // 3. Add-ins that suit the dish.
  const text = `${recipe.title} ${recipe.tags.join(' ')} ${recipe.ingredients.map((i) => i.name).join(' ')}`.toLowerCase();
  let tipped = false;
  for (const add of ADD_INS) {
    if (done()) break;
    if (has(add.name) || !add.fits(recipe, text)) continue;
    const ing: RecipeIngredient = { name: add.name, use: 'some', amount: add.amount(servings) };
    const next = [...ingredients, ing];
    if (!safe(next)) continue;
    if (have && !have(add.name)) {
      // Not in your kitchen: a tip, not a shopping trip (and not counted).
      if (!tipped) changes.push(t('plan.variants.protein.ifYouHave', { name: add.name }));
      tipped = true;
      continue;
    }
    ingredients = next;
    changes.push(t(add.note, { amount: ing.amount! }));
  }

  return { ingredients, changes, extra };
}

/** Is the high-protein version worth offering? It has to add at least MIN_PROTEIN_GAIN grams a serving. */
export function worthHighProtein(classic: Macros, highProtein: Macros): boolean {
  return highProtein.protein - classic.protein >= MIN_PROTEIN_GAIN;
}
