// "Sweet ways to use it up" on Tonight: desserts and bakes that save what's about
// to expire (banana bread for soft bananas, a crisp for the last apples).
// Logic lives in src/domain/sweetRescue.ts.

import { useEffect, useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAppData } from '../state';
import { sweetRescues } from '../domain/sweetRescue';
import { missingLabel } from '../domain/bookmarks';
import type { MealId } from '../domain/recipeTypes';
import { joinList } from '../i18n';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Card, H2, Muted, Row } from './ui';
import { countUse } from '../sync/featureUse';

/** Hidden while Tonight's meal is Dessert: the main list already shows them. */
export function SweetRescueCard({ meal }: { meal?: MealId }) {
  const { t } = useT();
  const C = useColors();
  const { allRecipes, items, planningProfile, tasteRatings } = useAppData();
  const ideas = useMemo(
    () => (meal === 'dessert' ? [] : sweetRescues(allRecipes, items, planningProfile, tasteRatings)),
    [meal, allRecipes, items, planningProfile, tasteRatings],
  );
  // For the owner dashboard: how many see the card, and how many open a recipe from it.
  const shown = ideas.length > 0;
  useEffect(() => {
    if (shown) countUse('sweet_card_seen');
  }, [shown]);
  if (!shown) return null;
  return (
    <Card>
      <H2>{t('tonight.sweet.title')}</H2>
      <Muted>{t('tonight.sweet.body')}</Muted>
      {ideas.map((s) => (
        <Pressable
          key={s.recipe.id}
          accessibilityRole="link"
          onPress={() => {
            countUse('sweet_card_tap');
            router.push({ pathname: '/recipe/[id]', params: { id: s.recipe.id } });
          }}
        >
          <View style={{ gap: 2 }}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>{s.recipe.title}</Text>
              <Text style={{ fontSize: 13, color: s.missing.length ? C.muted : C.primary }}>{missingLabel(s.missing)}</Text>
            </Row>
            <Muted>{t('tonight.sweet.usesUp', { items: joinList(s.usesExpiring) })}</Muted>
          </View>
        </Pressable>
      ))}
    </Card>
  );
}
