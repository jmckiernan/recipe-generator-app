// The Collections screen's data: every built-in collection (src/domain/collections.ts)
// built from the app's recipes, what's in My Food, and the allergies of whoever you're
// cooking for; and yours: Meal prep (src/domain/mealPrepCollection.ts) first, then the
// collections you made yourself (src/domain/userCollections.ts).

import { useEffect, useMemo, useState } from 'react';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { listBankUpdatedAt } from '../sync/bank';
import { buildCollections, type Collection } from '../domain/collections';
import { buildUserCollections } from '../domain/userCollections';
import { buildMealPrepCollection } from '../domain/mealPrepCollection';
import { useT } from '../i18n/LanguageProvider';

export function useCollections(): { ready: boolean; collections: Collection[]; mine: Collection[]; mealPrep: Collection } {
  const db = useSQLiteContext();
  const { ready, allRecipes, items, planningProfile, userCollections, findRecipe } = useAppData();
  const mealPrep = useMealPrepCollection();
  const [updatedAt, setUpdatedAt] = useState<Map<string, string>>();
  // Titles and blurbs are in the app language, so rebuild when it changes.
  const { lang } = useT();

  // Bank timestamps for "New this week"; re-read when the bank reloads.
  useEffect(() => {
    let cancelled = false;
    listBankUpdatedAt(db)
      .then((m) => {
        if (!cancelled) setUpdatedAt(m);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [db, allRecipes]);

  const collections = useMemo(
    () =>
      buildCollections({
        recipes: allRecipes,
        inventory: items,
        staples: planningProfile.staples,
        allergies: planningProfile.allergies,
        expiryWarnDays: planningProfile.expiryWarnDays,
        bankUpdatedAt: updatedAt,
        tablePrefs: planningProfile.cookingForPrefs,
        proteinFirst: planningProfile.proteinFirst,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lang: titles are translated inside
    [allRecipes, items, planningProfile, updatedAt, lang],
  );
  const mine = useMemo(
    () => [
      mealPrep,
      ...buildUserCollections(userCollections, {
        findRecipe,
        inventory: items,
        staples: planningProfile.staples,
        allergies: planningProfile.allergies,
        expiryWarnDays: planningProfile.expiryWarnDays,
      }),
    ],
    [mealPrep, userCollections, findRecipe, items, planningProfile.staples, planningProfile.allergies, planningProfile.expiryWarnDays],
  );
  return { ready, collections, mine, mealPrep };
}

/** The Meal prep collection alone, for Meal prep itself. */
export function useMealPrepCollection(): Collection {
  const { allRecipes, items, planningProfile, mealPrepChoices, findRecipe } = useAppData();
  // The title and blurb are in the app language.
  const { lang } = useT();
  return useMemo(
    () =>
      buildMealPrepCollection({
        recipes: allRecipes,
        choices: mealPrepChoices,
        findRecipe,
        inventory: items,
        staples: planningProfile.staples,
        allergies: planningProfile.allergies,
        expiryWarnDays: planningProfile.expiryWarnDays,
        tablePrefs: planningProfile.cookingForPrefs,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lang: the title is translated inside
    [allRecipes, mealPrepChoices, findRecipe, items, planningProfile, lang],
  );
}
