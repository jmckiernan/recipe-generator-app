// On a recipe a baby can share (domain/baby.ts): "👶 Baby-friendly", and under
// "Show tips for the baby" what to change for the baby's portion, the common
// allergens in the dish, and a reminder to cut food small. Nothing on other recipes.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { babyAllergenText, babyCheck, babyReviewTips, babyTipText } from '../domain/baby';
import type { Recipe } from '../domain/types';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Card, H2, Muted } from './ui';

/** `recipe`: the dish as you'll cook it (version and swaps applied). */
export function BabyNote({ recipe }: { recipe: Recipe }) {
  const { t, lang } = useT();
  const C = useColors();
  const [open, setOpen] = useState(false);
  const check = useMemo(() => babyCheck(recipe), [recipe]);
  if (!check.ok) return null;

  // The rules' tips first, then what the bank's one-time review adds for this dish.
  const tips = [...check.tips.map(babyTipText), ...babyReviewTips(recipe, lang)];
  const allergens = babyAllergenText(check.allergens);
  return (
    <Card>
      <H2>{`👶 ${t('plan.recipe.baby.title')}`}</H2>
      <Muted>{t('plan.recipe.baby.intro')}</Muted>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} testID="baby-note-toggle">
        <Text style={{ color: C.primary, fontWeight: '600' }}>{open ? t('plan.recipe.baby.hide') : t('plan.recipe.baby.show')}</Text>
      </Pressable>
      {open && (
        <View style={{ gap: 6 }}>
          <Text style={{ color: C.text, fontWeight: '700' }}>{t('plan.recipe.baby.tipsTitle')}</Text>
          {tips.length === 0 && <Text style={{ color: C.text, fontSize: 14 }}>{t('plan.recipe.baby.noTips')}</Text>}
          {tips.map((tip) => (
            <Text key={tip} style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>
              • {tip}
            </Text>
          ))}
          {allergens && (
            <>
              <Text style={{ color: C.text, fontWeight: '700' }}>{t('plan.recipe.baby.allergensTitle')}</Text>
              <Text style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>{allergens}</Text>
            </>
          )}
          <Muted>{t('plan.recipe.baby.disclaimer')}</Muted>
        </View>
      )}
    </Card>
  );
}
