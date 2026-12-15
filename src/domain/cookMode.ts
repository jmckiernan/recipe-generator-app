// Cook mode: a recipe as big, one-at-a-time steps, after an ingredient checklist.

import type { Recipe } from './types';
import { ingredientParts, ingredientText, scaleAmount, scaleStepText } from './scale';
import { swapFoods, type ChosenSwaps } from './swaps';
import { displayAmount, displayStep, type UnitSystem } from './units';
import { halfEggs } from './pans';
import { t } from '../i18n';

export interface CookStep {
  title?: string;
  text: string;
}

/**
 * The steps to show, scaled for the batch, one page each. Recipes without steps,
 * and quick ideas (kind "assembly") with a single step, get one "Put it together"
 * page that lists the ingredients too (only that page has a title).
 * A quick idea with several steps gets a page per step: joined into one page
 * they read as a wall of text.
 * With a unit system, measures and oven temperatures are shown in it (domain/units).
 */
export function cookSteps(recipe: Recipe, batches = 1, system?: UnitSystem, weigh = false): CookStep[] {
  const foods = recipe.ingredients.map((i) => i.name);
  const show = (st: string) => (system ? displayStep(st, batches, foods, system, { weigh }) : scaleStepText(st, batches, foods));
  const steps = recipe.steps.map((st) => st.trim()).filter(Boolean);
  if (steps.length === 0 || (recipe.kind === 'assembly' && steps.length === 1)) {
    const text = steps.length ? show(steps[0]) : t('plan.cook.putTogetherText');
    return [{ title: t('plan.cook.putTogether'), text }];
  }
  return steps.map((st) => ({ text: show(st) }));
}

export interface StepPart {
  text: string;
  /** A "they're ready when…" sentence: what to look for, set apart on the page. */
  cue: boolean;
}

// A sentence ends at . ! ? (maybe with a closing quote or bracket) before a capital letter.
// "3-4 min. per side" and "1.5 cups" don't end one.
const SENTENCE_END = /[.!?…]["”’)]?\s+(?=[A-ZÁÉÍÓÚÑÜ¿¡"“(])/g;
// "e.g. Parmesan" doesn't either.
const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|approx|vs|St|Dr|Mr|Mrs|Ms)\.$/i;
// "They're ready when…", "It's done when…", "You'll know it's ready…", "Están listas cuando…"
const CUE =
  /^(?:you(?:'|’)ll know\b|(?:(?:they|it|everything|the [a-z]+)\s*(?:'|’)?(?:re|s|are|is)\s+)?(?:ready|done)\s+when\b|(?:est[áa]n?\s+)?list[oa]s?\s+cuando\b)/i;

/**
 * A step split into its sentences, one short paragraph each, so a long step
 * isn't one block of text. Sentences saying what "ready" looks like are marked `cue`.
 */
export function stepParts(text: string): StepPart[] {
  const sentences: string[] = [];
  let start = 0;
  SENTENCE_END.lastIndex = 0;
  for (let m = SENTENCE_END.exec(text); m; m = SENTENCE_END.exec(text)) {
    const end = m.index + m[0].trimEnd().length;
    if (ABBREVIATION.test(text.slice(start, end))) continue;
    sentences.push(text.slice(start, end));
    start = m.index + m[0].length;
  }
  sentences.push(text.slice(start));
  return sentences
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => ({ text: s, cue: CUE.test(s) }));
}

export interface ChecklistItem {
  key: string;
  /** "1½ cups milk", "1 lb ripe strawberry, hulled and quartered" */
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
    // "1 lb ripe strawberry, hulled and quartered": a note in the amount goes after the name.
    const label = ingredientText(ingredientParts(amt, ing.name));
    const sw = chosen[ing.name];
    return {
      key: ing.name,
      label,
      optional: !!ing.optional,
      swap: sw ? { foods: swapFoods(sw), ratio: sw.ratio, note: sw.note } : undefined,
    };
  });
}
