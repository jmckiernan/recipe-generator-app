// "High-protein version with AI" on a recipe: the AI rewrites the dish to reach the
// protein bar (30 g a serving, 25 g at breakfast), it's saved to your recipes
// (bookmarked), and it opens. Paid by default: on the free plan it shows a lock
// instead (src/domain/features.ts), and the server refuses it either way.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import type { Recipe } from '../domain/types';
import { proteinBar } from '../domain/recipeTypes';
import { proteinGrams } from '../domain/protein';
import { savedHighProtein } from '../domain/proteinRewrite';
import { isPaidOnly, rewriteHighProtein } from '../ai/client';
import { useFeatureLocked } from '../sync/usePlan';
import * as repo from '../db/repo';
import { Button, Muted, useColors } from './ui';
import { PaidLock } from './PaidLock';
import { useT } from '../i18n/LanguageProvider';

export function AiHighProtein({ recipe }: { recipe: Recipe }) {
  const C = useColors();
  const { t } = useT();
  const db = useSQLiteContext();
  const data = useAppData();
  const locked = useFeatureLocked('ai_high_protein');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // The server said paid-only (the lock above can lag behind a change in the admin's list).
  const [refused, setRefused] = useState(false);
  const grams = proteinBar(recipe);
  const hint = t('plan.recipe.aiHighProteinHint', { grams });

  async function rewrite() {
    setBusy(true);
    setError(undefined);
    try {
      const out = await rewriteHighProtein({
        recipe,
        grams,
        proteinNow: proteinGrams(recipe),
        // Everyone at the table's allergies, like the versions above.
        profile: { ...data.profile, allergies: data.planningProfile.allergies },
        inventory: data.items,
      });
      const saved = savedHighProtein(recipe, out.recipe, out.changes);
      await repo.saveRecipe(db, saved);
      await repo.setMark(db, saved, { bookmarked: true });
      await data.refresh();
      router.push({ pathname: '/recipe/[id]', params: { id: saved.id } });
    } catch (e) {
      if (isPaidOnly(e)) setRefused(true);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (locked || refused) return <PaidLock feature="ai_high_protein" hint={hint} />;
  return (
    <View style={{ gap: 6 }}>
      <Button label={busy ? t('plan.recipe.aiHighProteinBusy') : t('plan.recipe.aiHighProtein')} kind="secondary" onPress={rewrite} disabled={busy} />
      <Muted>{hint}</Muted>
      {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
    </View>
  );
}
