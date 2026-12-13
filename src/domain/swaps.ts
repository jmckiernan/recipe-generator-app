// Ingredient swaps: "Out of buttermilk? Use milk + lemon juice (you have both)."
// A curated table of common kitchen substitutions. The recipe page only offers a
// swap when every food in it is in My Food (or a staple), and never one that
// contains an allergen for whoever you're cooking for, or something you dislike.

import type { Recipe, RecipeIngredient } from './types';
import { ingredientMatches } from './normalize';
import { isAllergen } from './taste';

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

const s = (id: string, forNames: string[], use: string[], ratio: string, note: string): Swap => ({ id, for: forNames, use, ratio, note });

const FRESH_HERBS = ['basil', 'oregano', 'thyme', 'parsley', 'rosemary', 'marjoram', 'sage'];

export const SWAPS: Swap[] = [
  // Dairy
  s('buttermilk-milk-lemon', ['buttermilk'], ['milk', 'lemon'], '1 cup milk + 1 tbsp lemon juice (about ½ lemon) per cup', 'Stir and let it sit 5 minutes to thicken.'),
  s('buttermilk-milk-vinegar', ['buttermilk'], ['milk', 'white vinegar'], '1 cup milk + 1 tbsp vinegar per cup', 'Stir and let it sit 5 minutes to thicken.'),
  s('buttermilk-yogurt', ['buttermilk'], ['plain yogurt', 'milk'], '¾ cup yogurt + ¼ cup milk per cup', 'Whisk until smooth.'),
  s('sour-cream-greek-yogurt', ['sour cream'], ['greek yogurt'], '1:1', 'A little tangier. Add it off the heat so it doesn\'t split.'),
  s('greek-yogurt-sour-cream', ['greek yogurt'], ['sour cream'], '1:1', 'Richer and a bit less tangy.'),
  s('sour-cream-yogurt', ['sour cream'], ['plain yogurt'], '1:1', 'Thinner. Strain it for a few minutes if you can.'),
  s('greek-yogurt-yogurt', ['greek yogurt'], ['plain yogurt'], '1:1', 'Thinner. Strain it in a paper towel to thicken.'),
  s('heavy-cream-milk-butter', ['heavy cream', 'whipping cream', 'cream'], ['milk', 'butter'], '¾ cup milk + ¼ cup melted butter per cup', 'For cooking and baking. It won\'t whip.'),
  s('heavy-cream-half-and-half', ['heavy cream', 'whipping cream', 'cream'], ['half and half'], '1:1', 'Lighter. Won\'t whip; simmer gently so it doesn\'t curdle.'),
  s('half-and-half-milk-cream', ['half and half'], ['milk', 'heavy cream'], '½ cup milk + ½ cup cream per cup', 'Stir together.'),
  s('milk-half-and-half', ['milk'], ['half and half', 'water'], '½ cup half and half + ½ cup water per cup', 'Works in cooking and baking.'),
  s('milk-oat-milk', ['milk'], ['oat milk'], '1:1', 'Use unsweetened for savory dishes.'),
  s('ricotta-cottage-cheese', ['ricotta'], ['cottage cheese'], '1:1', 'Blend or mash it smooth first.'),
  s('cottage-cheese-ricotta', ['cottage cheese'], ['ricotta'], '1:1', 'Creamier and less salty.'),
  s('parmesan-pecorino', ['parmesan'], ['pecorino'], '1:1', 'Saltier, so go easy on added salt.'),
  s('pecorino-parmesan', ['pecorino'], ['parmesan'], '1:1', 'Milder; add a pinch of salt.'),
  s('mozzarella-provolone', ['mozzarella'], ['provolone'], '1:1', 'Melts the same with more flavor.'),
  s('cheddar-monterey-jack', ['cheddar'], ['monterey jack'], '1:1', 'Milder, melts well.'),
  s('monterey-jack-cheddar', ['monterey jack'], ['cheddar'], '1:1', 'Sharper, melts well.'),
  s('mayo-greek-yogurt', ['mayonnaise', 'mayo'], ['greek yogurt'], '1:1', 'Tangier and lighter. Add a pinch of salt.'),
  s('coconut-milk-cream', ['coconut milk'], ['heavy cream'], '1:1', 'Rich and creamy, but not dairy-free.'),

  // Fats
  s('butter-oil', ['butter'], ['olive oil'], '¾ tbsp oil per tbsp butter', 'For sautéing and roasting, not for baking.'),
  s('olive-oil-butter', ['olive oil'], ['butter'], '1 tbsp butter per tbsp oil', 'For cooking. Watch the heat, butter burns sooner.'),
  s('vegetable-oil-olive-oil', ['vegetable oil', 'canola oil'], ['olive oil'], '1:1', 'Fine for most cooking; light olive oil is best for baking.'),

  // Sweeteners
  s('brown-sugar-molasses', ['brown sugar'], ['sugar', 'molasses'], '1 cup white sugar + 1 tbsp molasses per cup', 'Mix with a fork until even.'),
  s('brown-sugar-white', ['brown sugar'], ['sugar'], '1:1', 'Slightly less moist and caramel-y.'),
  s('honey-maple', ['honey'], ['maple syrup'], '1:1', 'Thinner, with a maple flavor.'),
  s('maple-honey', ['maple syrup'], ['honey'], '1:1', 'Thicker and sweeter; warm it to drizzle.'),

  // Eggs (baking)
  s('egg-flax', ['egg'], ['ground flaxseed', 'water'], '1 tbsp ground flaxseed + 3 tbsp water per egg', 'Baking only. Let it sit 5 minutes to gel.'),
  s('egg-banana', ['egg'], ['banana'], '¼ cup mashed banana per egg', 'Baking only; adds a banana flavor.'),
  s('egg-applesauce', ['egg'], ['applesauce'], '¼ cup applesauce per egg', 'Baking only; makes it moist and dense.'),

  // Citrus and acids
  s('lemon-lime', ['lemon'], ['lime'], '1:1', 'Same tartness, a little more floral.'),
  s('lime-lemon', ['lime'], ['lemon'], '1:1', 'Same tartness, a little brighter.'),
  s('lemon-juice-lime-juice', ['lemon juice'], ['lime'], '1:1 (fresh or bottled)', 'Same tartness.'),
  s('lime-juice-lemon-juice', ['lime juice'], ['lemon'], '1:1 (fresh or bottled)', 'Same tartness.'),
  s('lemon-juice-vinegar', ['lemon juice'], ['white vinegar'], '½ tsp vinegar per tsp lemon juice', 'For acidity in cooking, not for flavor.'),
  s('rice-vinegar-cider', ['rice vinegar'], ['apple cider vinegar'], '1:1 plus a pinch of sugar', 'A bit sharper; the sugar evens it out.'),
  s('white-wine-vinegar-cider', ['white wine vinegar', 'red wine vinegar'], ['apple cider vinegar'], '1:1', 'Fruity and close enough for dressings.'),
  s('white-wine-broth', ['white wine'], ['chicken broth', 'lemon'], '1 cup broth + 1 tsp lemon juice per cup', 'For cooking. Adds the brightness wine would.'),

  // Broth and stock
  s('chicken-broth-stock', ['chicken broth'], ['chicken stock'], '1:1', 'Stock is richer; taste before salting.'),
  s('chicken-stock-broth', ['chicken stock'], ['chicken broth'], '1:1', 'A little lighter.'),
  s('chicken-broth-vegetable', ['chicken broth', 'chicken stock'], ['vegetable broth'], '1:1', 'Lighter flavor, and vegetarian.'),
  s('vegetable-broth-chicken', ['vegetable broth', 'vegetable stock'], ['chicken broth'], '1:1', 'Richer, but not vegetarian.'),
  s('beef-broth-chicken', ['beef broth', 'beef stock'], ['chicken broth'], '1:1', 'Lighter. A splash of soy sauce adds depth.'),
  s('broth-bouillon', ['chicken broth', 'chicken stock', 'vegetable broth', 'beef broth'], ['bouillon', 'water'], '1 cube (or 1 tsp) + 1 cup hot water per cup', 'Saltier, so add salt at the end.'),

  // Alliums
  s('shallot-onion', ['shallot'], ['onion'], '½ small onion per shallot', 'A bit sharper; chop it finely.'),
  s('onion-shallot', ['onion'], ['shallot'], '3 shallots per medium onion', 'Milder and sweeter.'),
  s('onion-onion-powder', ['onion'], ['onion powder'], '1 tbsp powder per medium onion', 'Flavor only, no texture.'),
  s('garlic-powder', ['garlic'], ['garlic powder'], '⅛ tsp powder per clove', 'Add it with the liquids so it doesn\'t burn.'),
  s('garlic-powder-fresh', ['garlic powder'], ['garlic'], '1 clove per ⅛ tsp powder', 'Mince it finely.'),
  s('green-onion-chives', ['green onion', 'scallion'], ['chives'], '1:1', 'Milder; use the same way.'),
  s('chives-green-onion', ['chives'], ['green onion'], '1:1', 'Use the green tops, sliced thin.'),

  // Herbs: fresh to dried at 3:1
  ...FRESH_HERBS.map((h) =>
    s(`${h}-dried`, [h], ['italian seasoning'], '1 tsp dried per 1 tbsp fresh (3:1)', 'Add dried herbs early so they soften.'),
  ),
  s('cilantro-parsley', ['cilantro'], ['parsley'], '1:1', 'Different flavor, same fresh green finish.'),

  // Pantry
  s('breadcrumbs-crackers', ['breadcrumbs', 'bread crumbs', 'panko'], ['crackers'], '1:1, crushed', 'Crush in a bag with a rolling pin.'),
  s('tomato-sauce-paste', ['tomato sauce'], ['tomato paste', 'water'], '3 tbsp paste + ½ cup water per ½ cup sauce', 'Season to taste.'),
  s('cornstarch-flour', ['cornstarch'], ['flour'], '2 tbsp flour per tbsp cornstarch', 'For thickening. Cook a minute longer.'),
  s('baking-powder-soda', ['baking powder'], ['baking soda', 'cream of tartar'], '¼ tsp soda + ½ tsp cream of tartar per tsp', 'Mix right before using.'),
  s('soy-tamari', ['soy sauce'], ['tamari'], '1:1', 'Usually gluten-free, still soy.'),
  s('tamari-soy', ['tamari'], ['soy sauce'], '1:1', 'Contains wheat.'),
  s('flour-tortilla-corn', ['flour tortilla'], ['corn tortilla'], '2 corn per flour tortilla', 'Warm them so they don\'t crack.'),
  s('corn-tortilla-flour', ['corn tortilla'], ['flour tortilla'], '1 flour per 2 corn tortillas', 'Softer and chewier.'),

  // Proteins and produce
  s('ground-beef-turkey', ['ground beef'], ['ground turkey'], '1:1', 'Leaner; add a little oil to the pan.'),
  s('ground-turkey-beef', ['ground turkey'], ['ground beef'], '1:1', 'Richer; drain the fat.'),
  s('chicken-breast-thigh', ['chicken breast'], ['chicken thigh'], '1:1', 'Juicier; cook a few minutes longer.'),
  s('chicken-thigh-breast', ['chicken thigh'], ['chicken breast'], '1:1', 'Leaner; take it off the heat sooner.'),
  s('spinach-kale', ['spinach'], ['kale'], '1:1', 'Strip the stems and cook it a bit longer.'),
  s('kale-spinach', ['kale'], ['spinach'], '1:1', 'Wilts fast, so add it at the end.'),
  s('sweet-potato-squash', ['sweet potato'], ['butternut squash'], '1:1', 'Cooks a little faster.'),
  s('zucchini-yellow-squash', ['zucchini'], ['yellow squash'], '1:1', 'Use the same way.'),
  s('yellow-squash-zucchini', ['yellow squash'], ['zucchini'], '1:1', 'Use the same way.'),
];

/** The swaps listed for an ingredient, whether or not you have the food for them. */
export function swapsListedFor(ingredient: string): Swap[] {
  return SWAPS.filter((sw) => sw.for.some((f) => ingredientMatches(ingredient, f)));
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
  if (sw.use.length === 1) return 'you have it';
  if (sw.use.length === 2) return 'you have both';
  return 'you have all of them';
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
    const sw = chosen[ing.name];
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
