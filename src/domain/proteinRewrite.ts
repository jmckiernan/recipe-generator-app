// The AI high-protein version of a recipe ("High-protein version with AI" on the recipe
// screen; paid by default, src/domain/features.ts): when to offer it, and the recipe it
// saves to My recipes. The rule-based version (domain/proteinVersion.ts) stays free.

import type { Recipe } from './types';
import { isHighProtein, isSide } from './recipeTypes';
import { slug } from './recipeImport';
import { t } from '../i18n';

/**
 * Offer the AI rewrite for a main dish with ingredients that's under the protein bar,
 * unless the recipe bank already wrote a high-protein version of it (`curated`).
 */
export function offerAiHighProtein(r: Recipe, curated: boolean): boolean {
  return !curated && r.variant !== 'high-protein' && r.ingredients.length > 0 && !isSide(r) && !isHighProtein(r);
}

/** The rewritten recipe as one of your own: a new id, and a note saying what it came from and what changed. */
export function savedHighProtein(original: Recipe, rewritten: Recipe, changes: string[], now: Date = new Date()): Recipe {
  const what = changes.length ? ` ${t('plan.recipe.aiHighProteinChanges', { changes: changes.join('; ').replace(/[.\s]+$/, '') })}` : '';
  return {
    ...rewritten,
    id: `user-${slug(rewritten.title) || 'recipe'}-${now.getTime().toString(36)}`,
    source: 'user',
    notes: `${t('plan.recipe.aiHighProteinNote', { title: original.title })}${what}`.slice(0, 600),
  };
}
