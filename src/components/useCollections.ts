// The Collections screen's data: every collection (src/domain/collections.ts) built
// from the app's recipes, what's in My Food, and the allergies of whoever you're
// cooking for.

import { useEffect, useMemo, useState } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { listBankUpdatedAt } from '../sync/bank';
import { buildCollections, type Collection } from '../domain/collections';

export function useCollections(): { ready: boolean; collections: Collection[] } {
  const db = useSQLiteContext();
  const { ready, allRecipes, items, planningProfile } = useAppData();
  const [updatedAt, setUpdatedAt] = useState<Map<string, string>>();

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
      }),
    [allRecipes, items, planningProfile, updatedAt],
  );
  return { ready, collections };
}
