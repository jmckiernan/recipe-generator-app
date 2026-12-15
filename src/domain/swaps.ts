// Ingredient swaps: "Out of buttermilk? Use milk + lemon juice (you have both)."
// A curated table of common kitchen substitutions. The recipe page only offers a
// swap when every food in it is in My Food (or a staple), and never one that
// contains an allergen for whoever you're cooking for, or something you dislike.

import type { Recipe, RecipeIngredient } from './types';
import { ingredientIs, ingredientMatches, own } from './normalize';
import { isAllergen } from './taste';
import { t, type TKey } from '../i18n';

export interface Swap {
  id: string;
  /** Recipe ingredients this can stand in for. */
  for: string[];
  /** What you use instead, as foods in My Food. */
  use: string[];
  /** How much, e.g. "1 cup milk + 1 tbsp lemon juice per cup". */
  ratio: string;
  /** A short tip, e.g. "Stir and let it sit 5 minutes." */
  note: string;
}

/** A swap; its ratio and note are under plan.swapTips.<tip> and read when shown, in the app language. */
const s = (id: string, forNames: string[], use: string[], tip: string = id): Swap => ({
  id,
  for: forNames,
  use,
  get ratio() {
    return t(`plan.swapTips.${tip}.ratio` as TKey);
  },
  get note() {
    return t(`plan.swapTips.${tip}.note` as TKey);
  },
});

const FRESH_HERBS = ['basil', 'oregano', 'thyme', 'parsley', 'rosemary', 'marjoram', 'sage'];

export const SWAPS: Swap[] = [
  // Dairy
  s('buttermilk-milk-lemon', ['buttermilk'], ['milk', 'lemon']),
  s('buttermilk-milk-vinegar', ['buttermilk'], ['milk', 'white vinegar']),
  s('buttermilk-yogurt', ['buttermilk'], ['plain yogurt', 'milk']),
  s('sour-cream-greek-yogurt', ['sour cream'], ['greek yogurt']),
  s('greek-yogurt-sour-cream', ['greek yogurt'], ['sour cream']),
  s('sour-cream-yogurt', ['sour cream'], ['plain yogurt']),
  s('greek-yogurt-yogurt', ['greek yogurt'], ['plain yogurt']),
  s('heavy-cream-milk-butter', ['heavy cream', 'whipping cream', 'cream'], ['milk', 'butter']),
  s('heavy-cream-half-and-half', ['heavy cream', 'whipping cream', 'cream'], ['half and half']),
  s('half-and-half-milk-cream', ['half and half'], ['milk', 'heavy cream']),
  s('milk-half-and-half', ['milk'], ['half and half', 'water']),
  s('milk-oat-milk', ['milk'], ['oat milk']),
  s('ricotta-cottage-cheese', ['ricotta'], ['cottage cheese']),
  s('cottage-cheese-ricotta', ['cottage cheese'], ['ricotta']),
  s('parmesan-pecorino', ['parmesan'], ['pecorino']),
  s('pecorino-parmesan', ['pecorino'], ['parmesan']),
  s('mozzarella-provolone', ['mozzarella'], ['provolone']),
  s('cheddar-monterey-jack', ['cheddar'], ['monterey jack']),
  s('monterey-jack-cheddar', ['monterey jack'], ['cheddar']),
  s('mayo-greek-yogurt', ['mayonnaise', 'mayo'], ['greek yogurt']),
  s('coconut-milk-cream', ['coconut milk'], ['heavy cream']),

  // Fats
  s('butter-oil', ['butter'], ['olive oil']),
  s('olive-oil-butter', ['olive oil'], ['butter']),
  s('vegetable-oil-olive-oil', ['vegetable oil', 'canola oil'], ['olive oil']),

  // Sweeteners
  s('brown-sugar-molasses', ['brown sugar'], ['sugar', 'molasses']),
  s('brown-sugar-white', ['brown sugar'], ['sugar']),
  s('honey-maple', ['honey'], ['maple syrup']),
  s('maple-honey', ['maple syrup'], ['honey']),

  // Eggs (baking)
  s('egg-flax', ['egg'], ['ground flaxseed', 'water']),
  s('egg-banana', ['egg'], ['banana']),
  s('egg-applesauce', ['egg'], ['applesauce']),

  // Citrus and acids
  s('lemon-lime', ['lemon'], ['lime']),
  s('lime-lemon', ['lime'], ['lemon']),
  s('lemon-juice-lime-juice', ['lemon juice'], ['lime']),
  s('lime-juice-lemon-juice', ['lime juice'], ['lemon']),
  s('lemon-juice-vinegar', ['lemon juice'], ['white vinegar']),
  s('rice-vinegar-cider', ['rice vinegar'], ['apple cider vinegar']),
  s('white-wine-vinegar-cider', ['white wine vinegar', 'red wine vinegar'], ['apple cider vinegar']),
  s('white-wine-broth', ['white wine'], ['chicken broth', 'lemon']),

  // Broth and stock
  s('chicken-broth-stock', ['chicken broth'], ['chicken stock']),
  s('chicken-stock-broth', ['chicken stock'], ['chicken broth']),
  s('chicken-broth-vegetable', ['chicken broth', 'chicken stock'], ['vegetable broth']),
  s('vegetable-broth-chicken', ['vegetable broth', 'vegetable stock'], ['chicken broth']),
  s('beef-broth-chicken', ['beef broth', 'beef stock'], ['chicken broth']),
  s('broth-bouillon', ['chicken broth', 'chicken stock', 'vegetable broth', 'beef broth'], ['bouillon', 'water']),

  // Alliums
  s('shallot-onion', ['shallot'], ['onion']),
  s('onion-shallot', ['onion'], ['shallot']),
  s('onion-onion-powder', ['onion'], ['onion powder']),
  s('garlic-powder', ['garlic'], ['garlic powder']),
  s('garlic-powder-fresh', ['garlic powder'], ['garlic']),
  s('green-onion-chives', ['green onion', 'scallion'], ['chives']),
  s('chives-green-onion', ['chives'], ['green onion']),

  // Herbs: fresh to dried at 3:1
  ...FRESH_HERBS.map((h) =>
    s(`${h}-dried`, [h], ['italian seasoning'], 'herb-dried'),
  ),
  s('cilantro-parsley', ['cilantro'], ['parsley']),

  // Pantry
  s('breadcrumbs-crackers', ['breadcrumbs', 'bread crumbs', 'panko'], ['crackers']),
  s('tomato-sauce-paste', ['tomato sauce'], ['tomato paste', 'water']),
  s('cornstarch-flour', ['cornstarch'], ['flour']),
  s('baking-powder-soda', ['baking powder'], ['baking soda', 'cream of tartar']),
  s('soy-tamari', ['soy sauce'], ['tamari']),
  s('tamari-soy', ['tamari'], ['soy sauce']),
  s('flour-tortilla-corn', ['flour tortilla'], ['corn tortilla']),
  s('corn-tortilla-flour', ['corn tortilla'], ['flour tortilla']),

  // Proteins and produce
  s('ground-beef-turkey', ['ground beef'], ['ground turkey']),
  s('ground-turkey-beef', ['ground turkey'], ['ground beef']),
  s('chicken-breast-thigh', ['chicken breast'], ['chicken thigh']),
  s('chicken-thigh-breast', ['chicken thigh'], ['chicken breast']),
  s('spinach-kale', ['spinach'], ['kale']),
  s('kale-spinach', ['kale'], ['spinach']),
  s('sweet-potato-squash', ['sweet potato'], ['butternut squash']),
  s('zucchini-yellow-squash', ['zucchini'], ['yellow squash']),
  s('yellow-squash-zucchini', ['yellow squash'], ['zucchini']),
];

/**
 * The swaps listed for an ingredient, whether or not you have the food for them. Only for
 * the ingredient's own food: a recipe's "lemon" doesn't get the swaps for lemon juice.
 */
export function swapsListedFor(ingredient: string): Swap[] {
  return SWAPS.filter((sw) => sw.for.some((f) => ingredientIs(ingredient, f)));
}

export interface SwapContext {
  /** Is this food in My Food (or a staple)? */
  have: (name: string) => boolean;
  /** Allergies of whoever you're cooking for. Never relaxed. */
  allergies: string[];
  dislikes: string[];
}

/** Safe for the people eating: no allergens, nothing disliked. */
export function swapIsSafe(sw: Swap, ctx: Pick<SwapContext, 'allergies' | 'dislikes'>): boolean {
  if (sw.use.some((u) => isAllergen(u, ctx.allergies))) return false;
  return !sw.use.some((u) => ctx.dislikes.some((d) => d.trim() && (ingredientMatches(u, d) || ingredientMatches(d, u))));
}

/**
 * Swaps for a missing ingredient: `ready` uses only food you have; `buy` lists
 * other safe swaps, for an "or buy…" hint.
 */
export function swapOptions(ingredient: string, ctx: SwapContext): { ready: Swap[]; buy: Swap[] } {
  const safe = swapsListedFor(ingredient).filter((sw) => swapIsSafe(sw, ctx));
  const ready = safe.filter((sw) => sw.use.every(ctx.have));
  return { ready, buy: safe.filter((sw) => !ready.includes(sw)) };
}

/** "milk + lemon juice" */
export function swapFoods(sw: Swap): string {
  return sw.use.join(' + ');
}

/** "you have it" / "you have both" / "you have all three" */
export function haveLabel(sw: Swap): string {
  if (sw.use.length === 1) return t('plan.swaps.haveIt');
  if (sw.use.length === 2) return t('plan.swaps.haveBoth');
  return t('plan.swaps.haveAll');
}

/** Chosen swaps, by recipe ingredient name. */
export type ChosenSwaps = Record<string, Swap>;

/**
 * The recipe as you'll actually cook it: each swapped ingredient is replaced by
 * the swap's foods, so "what you need" and the I-made-this deduction use those.
 * The first food takes the original's amount used; the rest count as "some".
 */
export function applySwaps(recipe: Recipe, chosen: ChosenSwaps): Recipe {
  if (!Object.keys(chosen).length) return recipe;
  const ingredients: RecipeIngredient[] = recipe.ingredients.flatMap((ing) => {
    const sw = own(chosen, ing.name);
    if (!sw) return [ing];
    return sw.use.map((name, i) => ({ name, use: i === 0 ? ing.use : 'some', optional: ing.optional }));
  });
  return { ...recipe, ingredients };
}

/** Swaps as a link parameter: "buttermilk~buttermilk-milk-lemon|shallot~shallot-onion". */
export function encodeSwaps(chosen: ChosenSwaps): string {
  return Object.entries(chosen)
    .map(([name, sw]) => `${name}~${sw.id}`)
    .join('|');
}

/**
 * Read swaps back from a link. Unknown ids, swaps that don't fit the ingredient
 * and anything unsafe for the people eating are dropped.
 */
export function decodeSwaps(param: string | undefined, recipe: Recipe, ctx: Pick<SwapContext, 'allergies' | 'dislikes'>): ChosenSwaps {
  const out: ChosenSwaps = {};
  if (!param) return out;
  for (const part of param.split('|')) {
    const [name, id] = part.split('~');
    const sw = SWAPS.find((x) => x.id === id);
    if (!sw || !name || !recipe.ingredients.some((i) => i.name === name)) continue;
    if (!swapsListedFor(name).includes(sw) || !swapIsSafe(sw, ctx)) continue;
    out[name] = sw;
  }
  return out;
}
