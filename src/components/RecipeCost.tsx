// One line on the recipe page: rough grocery cost per serving and for the batch.

import { costPerServing, formatEstimate } from '../domain/cost';
import type { Recipe } from '../domain/types';
import { Muted } from './ui';

export function RecipeCost({ recipe, servings }: { recipe: Recipe; servings?: number }) {
  if (!recipe.ingredients.length) return null;
  const each = costPerServing(recipe);
  const n = servings ?? recipe.servings ?? 2;
  return (
    <Muted>
      💵 {formatEstimate(each, true)} a serving
      {n > 1 ? ` · ${formatEstimate(each * n, true)} for ${n}` : ''} (estimated grocery cost)
    </Muted>
  );
}
