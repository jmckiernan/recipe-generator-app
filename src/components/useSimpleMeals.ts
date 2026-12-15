// The Simple meals screen's data (src/domain/simpleMeals.ts): every 2-, 3- and
// 4-ingredient recipe the app has, split by what's in My Food, for whoever you're
// cooking for. Tonight and Collections use it too, for "N you can make now".

import { useMemo } from 'react';
import { useAppData } from '../state';
import { freeFoodsUsed, simpleCount, simpleMealsView, type SimpleCount, type SimpleKind, type SimpleView } from '../domain/simpleMeals';
import type { Recipe } from '../domain/types';
import { joinList, t, type TKey } from '../i18n';

export function useSimpleMeals(filters: { count?: SimpleCount; kind?: SimpleKind } = {}): SimpleView {
  const { allRecipes, items, planningProfile } = useAppData();
  const { count, kind } = filters;
  return useMemo(
    () =>
      simpleMealsView({
        recipes: allRecipes,
        inventory: items,
        staples: planningProfile.staples,
        // planningProfile has the allergies of everyone you're cooking for.
        allergies: planningProfile.allergies,
        expiryWarnDays: planningProfile.expiryWarnDays,
        tablePrefs: planningProfile.cookingForPrefs,
        count,
        kind,
      }),
    [allRecipes, items, planningProfile, count, kind],
  );
}

/** "3 ingredients + salt, pepper and oil": the honest count, and the free foods it also uses. */
export function simpleCountLabel(r: Recipe): string {
  const ingredients = t('library.simpleMealsScreen.count', { count: simpleCount(r) });
  const free = freeFoodsUsed(r).map((f) => t(`library.simpleMealsScreen.free.${f}` as TKey));
  return free.length ? t('library.simpleMealsScreen.plusFree', { ingredients, free: joinList(free) }) : ingredients;
}

/** The brand tip for one of a recipe's ingredients ("Boursin"), if it has one. */
export function brandOf(r: Recipe, name: string): string | undefined {
  return r.ingredients.find((i) => i.name === name)?.brand;
}
