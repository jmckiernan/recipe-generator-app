// The one recipe search the app uses (Collections, Tonight, Week plan): the query is
// debounced, then matched locally against every recipe (domain/search). Recipes with
// an allergen for whoever you're cooking for are left out, as everywhere else.

import { useEffect, useMemo, useState } from 'react';
import { useAppData } from '../state';
import { hasQuery, searchRecipes, type SearchHit } from '../domain/search';
import { violatesAllergies } from '../domain/taste';
import type { RecipeTypeId } from '../domain/recipeTypes';
import type { Recipe } from '../domain/types';

/** Wait until typing stops for `ms` before using a new value. */
export function useDebounced<T>(value: T, ms = 200): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Every recipe that's safe for whoever you're cooking for (the pool search and filters work over). */
export function useSafeRecipes(): Recipe[] {
  const { allRecipes, planningProfile } = useAppData();
  const allergies = planningProfile.allergies;
  return useMemo(() => allRecipes.filter((r) => !violatesAllergies(r, allergies)), [allRecipes, allergies]);
}

export interface RecipeSearch {
  /** Matches, best first. Empty when nothing is asked. */
  hits: SearchHit[];
  /** The query that was searched (after the pause). */
  searched: string;
  /** A query or a filter is on. */
  active: boolean;
  /** Typing hasn't settled yet. */
  pending: boolean;
}

export function useRecipeSearch(
  query: string,
  opts: { gear?: string[]; types?: RecipeTypeId[]; pool?: Recipe[] } = {},
): RecipeSearch {
  const safe = useSafeRecipes();
  const pool = opts.pool ?? safe;
  const searched = useDebounced(query.trim(), 200);
  const { gear, types } = opts;
  const gearKey = gear?.join(',') ?? '';
  const typeKey = types?.join(',') ?? '';
  const active = hasQuery(searched) || !!gear?.length || !!types?.length;
  const hits = useMemo(
    () => (active ? searchRecipes(pool, searched, { gear, types }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keys stand for the arrays
    [pool, searched, gearKey, typeKey, active],
  );
  return { hits, searched, active, pending: searched !== query.trim() };
}
