// Ready-made versions of recipe bank dishes: a 20-minute version and a
// high-protein version, written and checked when the bank was made (not
// rule-based like lighter / hearty). When your filters ask for one, it takes
// the dish's place in suggestions, so each dish still shows up only once.

import type { BankVariant, Recipe } from './types';
import type { RecipeTypeId } from './recipeTypes';
import { minutesLabel } from './userRecipe';
import { recipeMatchesTypes, recipeReady } from './recipeFacts';
import { t } from '../i18n';

export interface BankVersions {
  quick?: Recipe;
  highProtein?: Recipe;
}

export const VERSION_LABEL: Record<BankVariant, string> = {
  get quick() {
    return t('plan.versions.quick');
  },
  get 'high-protein'() {
    return t('plan.versions.highProtein');
  },
};

/** Group versions under the id of the dish they belong to. */
export function versionsByMain(variants: Iterable<Recipe>): Map<string, BankVersions> {
  const out = new Map<string, BankVersions>();
  for (const v of variants) {
    if (!v.variantOf || !v.variant) continue;
    const entry = out.get(v.variantOf) ?? {};
    if (v.variant === 'quick') entry.quick = v;
    else entry.highProtein = v;
    out.set(v.variantOf, entry);
  }
  return out;
}

export interface VersionWants {
  maxMinutes?: number;
  types?: RecipeTypeId[];
  /** Protein first is on (Taste & settings): dishes under the protein bar show their high-protein version. */
  proteinFirst?: boolean;
}

/**
 * Which version of a dish to show:
 * 1. "High protein" picked (or Protein first on and the dish itself isn't high protein),
 *    and the high-protein version fits the time: that one.
 * 2. The dish itself fits the time: the dish.
 * 3. Otherwise the 20-minute version, if it fits.
 * Nothing fits: the dish, and the time filter leaves it out as before.
 */
export function pickVersion(main: Recipe, versions: BankVersions | undefined, wants: VersionWants): Recipe {
  if (!versions) return main;
  const fits = (r: Recipe) => wants.maxMinutes === undefined || recipeReady(r) <= wants.maxMinutes;
  const protein = wants.types?.includes('high-protein') || (wants.proteinFirst && !recipeMatchesTypes(main, ['high-protein']));
  if (protein && versions.highProtein && fits(versions.highProtein)) return versions.highProtein;
  if (fits(main)) return main;
  if (versions.quick && fits(versions.quick)) return versions.quick;
  return main;
}

/** Swap in the version that fits what was asked for, dish by dish. */
export function withVersions(recipes: Recipe[], versions: Map<string, BankVersions>, wants: VersionWants): Recipe[] {
  if (versions.size === 0) return recipes;
  return recipes.map((r) => pickVersion(r, versions.get(r.id), wants));
}

/** Links between a bank dish and its versions, for the recipe screen. Empty when it has none. */
export function versionLinks(dish: Recipe | undefined, versions: BankVersions | undefined): { id: string; label: string }[] {
  if (!dish || !versions || (!versions.quick && !versions.highProtein)) return [];
  const out = [{ id: dish.id, label: t('plan.versions.originalChip', { time: minutesLabel(dish) }) }];
  if (versions.quick) out.push({ id: versions.quick.id, label: t('plan.versions.quickChip', { time: minutesLabel(versions.quick) }) });
  const hp = versions.highProtein;
  if (hp) out.push({ id: hp.id, label: hp.nutrition ? t('plan.versions.highProteinChipGrams', { grams: hp.nutrition.protein }) : t('plan.versions.highProteinChip') });
  return out;
}
