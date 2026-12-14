// "In season now" on Tonight: 4–8 recipes from the local recipe bank that use this
// month's produce (src/domain/seasonal.ts), the ones you can mostly make from what
// you have first. Offline: no AI, no network.

import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAppData } from '../state';
import { inSeasonProduce, seasonalPicks, type SeasonalPick } from '../domain/seasonal';
import { minutesLabel } from '../domain/userRecipe';
import { Card, H2, Muted } from './ui';
import type { PressState } from './layout';
import { makeStyles } from './useTheme';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function status(p: SeasonalPick): string {
  if (p.canMake) return 'You can make this now';
  if (p.missing.length === 0) return '';
  if (p.missing.length <= 2) return `Need ${p.missing.join(' and ')}`;
  return `Need ${p.missing.length} things`;
}

export function SeasonalPicks({ today }: { today?: Date }) {
  const st = useSeasonStyles();
  const { allRecipes, items, planningProfile } = useAppData();
  // The date only matters to the day; re-render on new data is enough.
  const date = useMemo(() => today ?? new Date(), [today]);
  const picks = useMemo(
    () =>
      seasonalPicks({
        recipes: allRecipes,
        inventory: items,
        staples: planningProfile.staples,
        allergies: planningProfile.allergies,
        today: date,
      }),
    [allRecipes, items, planningProfile, date],
  );
  if (picks.length === 0) return null;
  const produce = inSeasonProduce(date);

  return (
    <Card>
      <View style={st.head}>
        <H2>🍃 In season now</H2>
        <Pressable
          onPress={() => router.push({ pathname: '/collections', params: { seasonal: '1' } })}
          accessibilityRole="link"
          accessibilityLabel="See all seasonal recipes"
          hitSlop={8}
        >
          <Text style={st.link}>See all ›</Text>
        </Pressable>
      </View>
      <Muted>
        {MONTHS[date.getMonth()]}: {produce.slice(0, 6).join(', ')}
        {produce.length > 6 ? ', and more' : ''}
      </Muted>
      <View style={st.list}>
        {picks.map((p) => {
          const s = status(p);
          return (
            <Pressable
              key={p.recipe.id}
              accessibilityRole="link"
              onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: p.recipe.id } })}
              style={({ hovered }: PressState) => [st.row, hovered && st.rowHover]}
            >
              <View style={st.titleRow}>
                <Text style={st.title} numberOfLines={2}>
                  {p.recipe.title}
                </Text>
                <Text style={st.meta}>{minutesLabel(p.recipe)}</Text>
              </View>
              <Text style={st.meta} numberOfLines={1}>
                {p.reason}
              </Text>
              {s ? (
                <Text style={[st.meta, p.canMake && st.ready]} numberOfLines={1}>
                  {p.canMake ? '✓ ' : ''}
                  {s}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const useSeasonStyles = makeStyles((C) => ({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  link: { color: C.primary, fontWeight: '600' },
  list: { gap: 2 },
  row: { paddingVertical: 6, paddingHorizontal: 6, marginHorizontal: -6, borderRadius: 8, gap: 2 },
  rowHover: { backgroundColor: C.primarySoft },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' },
  title: { fontSize: 15, fontWeight: '600', color: C.text, flexShrink: 1 },
  meta: { fontSize: 13, color: C.muted },
  ready: { color: C.primary, fontWeight: '600' },
}));
