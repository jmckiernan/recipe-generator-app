// "Protein first" (Taste & settings): high-protein dishes rank higher everywhere the
// app suggests food (Tonight, Week plan, Meal prep), bank dishes show their
// high-protein version, recipes open on it, and AI ideas aim for the protein bar.
// It ranks, it never hides: the "High protein" type on Tonight is the strict filter.
//
// Grams come from the recipe's own nutrition when it has some, else the estimate
// (domain/nutrition), so the number on the card and the "High protein" label agree.

import type { Profile, Recipe } from './types';
import { HIGH_PROTEIN_BREAKFAST_GRAMS, HIGH_PROTEIN_GRAMS, proteinBar, type MealId } from './recipeTypes';
import { recipeMacrosCached } from './recipeFacts';
import { t } from '../i18n';

/** Most a dish's protein can add to its score. Less than one food that expires today (9), so that still comes first. */
export const MAX_PROTEIN_BOOST = 8;

export function proteinFirstOn(profile: Pick<Profile, 'proteinFirst'>): boolean {
  return !!profile.proteinFirst;
}

/** Protein in a serving, in grams. */
export function proteinGrams(r: Recipe): number {
  return recipeMacrosCached(r).protein;
}

/**
 * Score added for a dish's protein when Protein first is on: nothing up to a third
 * of the bar, rising to MAX_PROTEIN_BOOST at the bar (30 g, 25 g at breakfast),
 * and no more past it, so a 60 g dish doesn't beat a 35 g one just for size.
 */
export function proteinBoost(r: Recipe): number {
  const bar = proteinBar(r);
  // (grams - bar/3) / (bar * 2/3), written so that grams === bar gives exactly 1.
  const share = (3 * proteinGrams(r) - bar) / (2 * bar);
  return MAX_PROTEIN_BOOST * Math.min(1, Math.max(0, share));
}

/** "38 g protein", or "≈38 g protein" when it's the estimate rather than the recipe's own nutrition. */
export function proteinLabel(r: Recipe): string {
  const grams = proteinGrams(r);
  return r.nutrition ? t('plan.protein.grams', { grams }) : t('plan.protein.about', { grams });
}

/** The protein a serving should reach when the AI writes a recipe: 25 g at breakfast, 30 g otherwise. */
export function aiProteinTarget(meal: MealId | undefined): number {
  return meal === 'breakfast' ? HIGH_PROTEIN_BREAKFAST_GRAMS : HIGH_PROTEIN_GRAMS;
}
