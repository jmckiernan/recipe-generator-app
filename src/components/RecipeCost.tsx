// One line on the recipe page: rough grocery cost per serving and for the batch.

import { costPerServing, formatEstimate } from '../domain/cost';
import type { Recipe } from '../domain/types';
import { Muted } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function RecipeCost({ recipe, servings }: { recipe: Recipe; servings?: number }) {
  const { t } = useT();
  if (!recipe.ingredients.length) return null;
  const each = costPerServing(recipe);
  const n = servings ?? recipe.servings ?? 2;
  return (
    <Muted>
      {n > 1
        ? t('plan.cost.perServingTotal', { each: formatEstimate(each, true), total: formatEstimate(each * n, true), count: n })
        : t('plan.cost.perServing', { each: formatEstimate(each, true) })}
    </Muted>
  );
}
