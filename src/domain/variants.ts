// Lighter / classic / hearty / high-protein versions of any recipe (feature #14: cut vs
// bulk; high protein is domain/proteinVersion). Rule-based so it works offline on
// built-in and AI recipes alike.

import type { Recipe, RecipeIngredient, Style, UseAmount } from './types';
import { coreName, ingredientMatches } from './normalize';
import { violatesAllergies } from './taste';
import { addMacros, estimateMacros, ingredientMacros, ingredientServing, recipeMacros, type Macros } from './nutrition';
import { highProteinPlan } from './proteinVersion';
import { isBaking, isDessert } from './recipeTypes';
import { t, type TKey } from '../i18n';

/** Calories per serving: the recipe's own nutrition when it has it, else the rough estimate (see nutrition.ts). */
export function estimateKcal(recipe: Recipe): number {
  return recipeMacros(recipe).kcal;
}

interface Swap {
  from: string;
  to: string;
  use?: UseAmount;
  /** The change's note, under plan.variants.swaps (read when shown, in the app language). */
  note: string;
}

const LIGHTER_SWAPS: Swap[] = [
  { from: 'cream', to: 'greek yogurt', note: 'cream' },
  { from: 'sour cream', to: 'greek yogurt', note: 'sourCream' },
  { from: 'mayo', to: 'greek yogurt', note: 'mayo' },
  { from: 'ground beef', to: 'ground turkey', note: 'groundBeef' },
  { from: 'sausage', to: 'chicken sausage', note: 'sausage' },
  { from: 'bacon', to: 'turkey bacon', note: 'bacon' },
  { from: 'chicken thigh', to: 'chicken breast', note: 'chickenThigh' },
  { from: 'rice', to: 'cauliflower rice', note: 'rice' },
  { from: 'pasta', to: 'whole-wheat pasta', use: 'some', note: 'pasta' },
  { from: 'tortilla', to: 'low-carb tortilla', note: 'tortilla' },
  { from: 'bread', to: 'whole-grain bread', note: 'bread' },
  { from: 'butter', to: 'olive oil', use: 'some', note: 'butter' },
];

/** Ingredients that get cut back rather than swapped in the lighter version. */
const CUT_BACK = ['cheese', 'cheddar', 'mozzarella', 'parmesan', 'granola', 'peanut butter', 'dressing', 'honey'];

const PROTEINS = ['chicken', 'beef', 'turkey', 'shrimp', 'salmon', 'sausage', 'egg', 'tofu', 'steak', 'pork'];

export interface Variant {
  recipe: Recipe;
  changes: string[];
  kcal: number;
  macros: Macros;
}

const SUFFIX: Record<Exclude<Style, 'classic'>, string> = { lighter: 'lighter', hearty: 'hearty', 'high-protein': 'high-protein' };

/**
 * Lighter, hearty and high protein are rules for savory meals (lean protein, more
 * vegetables, a fried egg on top, half again as much chicken). Baking is chemistry:
 * butter can't become olive oil in a cookie, Greek yogurt changes a cheesecake, and
 * brownies don't want spinach. Desserts and bakes only come as they are (a bank
 * dessert's own curated high-protein version still shows).
 */
export function hasStyles(recipe: Recipe): boolean {
  return !isDessert(recipe) && !isBaking(recipe);
}

/**
 * Desserts and bakes (see hasStyles) always come back as the classic recipe.
 *
 * @param allergies Never added by a version. The high-protein version also leaves out
 *   anything in `avoid` (your dislikes) when it adds food.
 * @param have Optional "is this in my kitchen?" check. When you have the original
 *   ingredient but not the lighter swap, the swap becomes a suggestion and the
 *   original stays (in a smaller amount), so a lighter version never sends you shopping.
 */
export function makeVariant(
  recipe: Recipe,
  style: Style,
  allergies: string[] = [],
  have?: (name: string) => boolean,
  avoid: string[] = [],
): Variant {
  if (style === 'classic' || !hasStyles(recipe)) {
    const macros = recipeMacros(recipe);
    return { recipe, changes: [], kcal: macros.kcal, macros };
  }

  let ingredients: RecipeIngredient[] = recipe.ingredients.map((i) => ({ ...i }));
  const changes: string[] = [];
  const has = (n: string) => ingredients.some((i) => ingredientMatches(i.name, n));
  // Only accept a change if it doesn't introduce an allergen.
  const safe = (ings: RecipeIngredient[]) => !violatesAllergies({ ...recipe, ingredients: ings }, allergies);

  if (style === 'lighter') {
    for (const swap of LIGHTER_SWAPS) {
      // A store meal's products are the point of it (Shawarma Chicken Thighs stay, not plain breast).
      const idx = ingredients.findIndex(
        (i) => !i.product && ingredientMatches(i.name, swap.from) && coreName(i.name) !== coreName(swap.to),
      );
      if (idx < 0) continue;
      const original = ingredients[idx];
      if (have && have(original.name) && !have(swap.to)) {
        if (original.use !== 'some') {
          ingredients = ingredients.map((ing, j) => (j === idx ? { ...ing, use: 'some' as UseAmount } : ing));
          changes.push(t('plan.variants.smallerPortion', { name: original.name, to: swap.to }));
        } else {
          changes.push(t('plan.variants.swapIn', { to: swap.to }));
        }
        continue;
      }
      const next = ingredients.slice();
      next[idx] = { ...original, name: swap.to, use: swap.use ?? original.use };
      if (!safe(next)) continue;
      ingredients = next;
      changes.push(t(`plan.variants.swaps.${swap.note}` as TKey));
    }
    for (const c of CUT_BACK) {
      const ing = ingredients.find((i) => ingredientMatches(i.name, c) && i.use !== 'some');
      if (!ing) continue;
      ing.use = 'some';
      changes.push(t('plan.variants.halfThe', { name: ing.name }));
    }
    if (!has('spinach') && !has('broccoli') && recipe.kind === 'recipe') {
      const next = [...ingredients, { name: 'spinach', use: 'half' as UseAmount, optional: true }];
      if (safe(next)) {
        ingredients = next;
        changes.push(t('plan.variants.spinach'));
      }
    }
    const fats = ingredients.filter((i) => ['olive oil', 'vegetable oil', 'butter', 'oil'].some((f) => ingredientMatches(i.name, f)));
    if (fats.length) changes.push(t('plan.variants.spray'));
  }

  let extra: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  if (style === 'high-protein') {
    const plan = highProteinPlan(recipe, (ings) => safe(ings) && !violatesAllergies({ ...recipe, ingredients: ings }, avoid), have);
    ingredients = plan.ingredients;
    changes.push(...plan.changes);
    extra = plan.extra;
  }

  if (style === 'hearty') {
    const protein = ingredients.find((i) => PROTEINS.some((p) => ingredientMatches(i.name, p)));
    if (protein) {
      changes.push(t('plan.variants.doubleProtein', { name: protein.name }));
    } else {
      const next = [...ingredients, { name: 'egg', use: 'all' as UseAmount, optional: true }];
      if (safe(next)) {
        ingredients = next;
        changes.push(t('plan.variants.friedEgg'));
      }
    }
    const extras: [string, string][] = [
      ['cheese', t('plan.variants.extras.cheese')],
      ['avocado', t('plan.variants.extras.avocado')],
      ['rice', t('plan.variants.extras.rice')],
      ['bread', t('plan.variants.extras.bread')],
    ];
    let added = 0;
    for (const [name, note] of extras) {
      if (added >= 2 || has(name)) continue;
      if (name === 'bread' && (has('rice') || has('pasta') || has('tortilla'))) continue;
      if (name === 'rice' && (has('bread') || has('pasta') || has('tortilla') || recipe.kind === 'assembly')) continue;
      const next = [...ingredients, { name, use: 'some' as UseAmount, optional: true }];
      if (!safe(next)) continue;
      ingredients = next;
      changes.push(note);
      added += 1;
    }
    changes.push(t('plan.variants.generous'));
  }

  const out: Recipe = {
    ...recipe,
    id: `${recipe.id}~${style}`,
    title: `${recipe.title} (${SUFFIX[style]})`,
    ingredients,
    tags: [...recipe.tags, style],
  };

  // Hearty doubles the protein, and high protein may add "half again as much" of something
  // with no amount to scale: a plain ingredient list can't express either, so add it to the estimate.
  let macros = addMacros(estimateMacros(out), extra);
  if (style === 'lighter') {
    // "A spray instead of a pour" ≈ half the cooking fat.
    for (const f of ingredients.filter((i) => ['olive oil', 'vegetable oil', 'butter', 'oil'].some((x) => ingredientMatches(i.name, x)))) {
      const m = ingredientMacros(f.name, f.use);
      macros = addMacros(macros, { kcal: -Math.round(m.kcal / 20) * 10, protein: 0, carbs: 0, fat: -Math.round(m.fat / 2) });
    }
  }
  if (style === 'hearty') {
    const protein = ingredients.find((i) => PROTEINS.some((p) => ingredientMatches(i.name, p)));
    if (protein) macros = addMacros(macros, ingredientServing(protein, recipe.servings));
    macros = addMacros(macros, { kcal: 60, protein: 0, carbs: 0, fat: 7 }); // the extra oil or butter
  }
  if (recipe.nutrition) {
    // The recipe came with real nutrition: start from it and apply only the
    // estimated difference this version makes.
    const base = estimateMacros(recipe);
    macros = nonNegative(addMacros(recipe.nutrition, {
      kcal: macros.kcal - base.kcal,
      protein: macros.protein - base.protein,
      carbs: macros.carbs - base.carbs,
      fat: macros.fat - base.fat,
    }));
    out.nutrition = macros = rounded(macros);
  }
  macros = rounded(macros);
  return { recipe: out, changes, kcal: macros.kcal, macros };
}

const rounded = (m: Macros): Macros => ({
  kcal: Math.round(m.kcal / 10) * 10,
  protein: Math.round(m.protein),
  carbs: Math.round(m.carbs),
  fat: Math.round(m.fat),
});

const nonNegative = (m: Macros): Macros => ({
  kcal: Math.max(0, m.kcal),
  protein: Math.max(0, m.protein),
  carbs: Math.max(0, m.carbs),
  fat: Math.max(0, m.fat),
});

/** Parse "<baseId>~lighter" back into its parts. */
export function parseVariantId(id: string): { baseId: string; style: Style } {
  const [baseId, style] = id.split('~');
  return { baseId, style: style === 'lighter' || style === 'hearty' || style === 'high-protein' ? style : 'classic' };
}
