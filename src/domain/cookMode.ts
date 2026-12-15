// Cook mode: a recipe as big, one-at-a-time steps, after an ingredient checklist.

import type { Recipe } from './types';
import { nameForAmount, scaleAmount, scaleStepText } from './scale';
import { swapFoods, type ChosenSwaps } from './swaps';
import { displayAmount, displayStep, type UnitSystem } from './units';
import { halfEggs } from './pans';
import { t } from '../i18n';

export interface CookStep {
  title?: string;
  text: string;
}

/**
 * The steps to show, scaled for the batch. Quick ideas (kind "assembly") and
 * recipes without steps get one "Put it together" step.
 * With a unit system, measures and oven temperatures are shown in it (domain/units).
 */
export function cookSteps(recipe: Recipe, batches = 1, system?: UnitSystem, weigh = false): CookStep[] {
  const foods = recipe.ingredients.map((i) => i.name);
  const show = (st: string) => (system ? displayStep(st, batches, foods, system, { weigh }) : scaleStepText(st, batches, foods));
  const steps = recipe.steps.map((st) => st.trim()).filter(Boolean);
  if (recipe.kind === 'assembly' || steps.length === 0) {
    const text = steps.length ? steps.map(show).join(' ') : t('plan.cook.putTogetherText');
    return [{ title: t('plan.cook.putTogether'), text }];
  }
  return steps.map((st) => ({ text: show(st) }));
}

export interface ChecklistItem {
  key: string;
  /** "1½ cups milk" */
  label: string;
  optional: boolean;
  /** Swapped: what you're using instead, and how much. */
  swap?: { foods: string; ratio: string; note: string };
}

/**
 * The ingredient checklist: amounts scaled to the batch, swapped ingredients
 * shown as what you'll actually use.
 * `amountOf` gives the single-batch amount (from the recipe or the amounts table).
 */
export function cookChecklist(
  recipe: Recipe,
  batches: number,
  chosen: ChosenSwaps,
  amountOf: (name: string) => string | undefined,
  /** Show amounts in this unit system, rounded for any number of servings (domain/units). */
  system?: UnitSystem,
  /** Bake by weight: grams for flour, sugar, butter... (`weighsIn`). */
  weigh = false,
): ChecklistItem[] {
  // A bake keeps half an egg (domain/pans): 1½ eggs, not 2.
  const opts = { halfEggs: halfEggs(recipe), weigh };
  return recipe.ingredients.map((ing) => {
    const one = ing.amount ?? amountOf(ing.name);
    const amt = one ? (system ? displayAmount(one, ing.name, batches, system, opts) : scaleAmount(one, batches)) : undefined;
    const label = `${amt ? `${amt} ` : ''}${nameForAmount(amt, ing.name)}`;
    const sw = chosen[ing.name];
    return {
      key: ing.name,
      label,
      optional: !!ing.optional,
      swap: sw ? { foods: swapFoods(sw), ratio: sw.ratio, note: sw.note } : undefined,
    };
  });
}
