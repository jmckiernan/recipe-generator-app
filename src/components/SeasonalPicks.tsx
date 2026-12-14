// "In season now" on Tonight: 4–8 recipes from the local recipe bank that use this
// month's produce (src/domain/seasonal.ts), the ones you can mostly make from what
// you have first. Offline: no AI, no network.

import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAppData } from '../state';
import { inSeasonProduce, produceLabel, seasonalPicks, type SeasonalPick } from '../domain/seasonal';
import { minutesLabel } from '../domain/userRecipe';
import { joinList, localeTag, t } from '../i18n';
import { useT } from '../i18n/LanguageProvider';
import { Card, H2, Muted } from './ui';
import type { PressState } from './layout';
import { makeStyles } from './useTheme';

/** "December" / "Diciembre". */
const monthName = (d: Date) => {
  const m = d.toLocaleDateString(localeTag(), { month: 'long' });
  return m.charAt(0).toUpperCase() + m.slice(1);
};

function status(p: SeasonalPick): string {
  if (p.canMake) return t('tonight.seasonal.canMake');
  if (p.missing.length === 0) return '';
  if (p.missing.length <= 2) return t('tonight.seasonal.needItems', { items: joinList(p.missing) });
  return t('tonight.seasonal.needCount', { count: p.missing.length });
}

export function SeasonalPicks({ today }: { today?: Date }) {
  const { lang } = useT();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lang: the reasons are text in the app's language
    [allRecipes, items, planningProfile, date, lang],
  );
  if (picks.length === 0) return null;
  const produce = inSeasonProduce(date);

  return (
    <Card>
      <View style={st.head}>
        <H2>{t('tonight.seasonal.title')}</H2>
        <Pressable
          onPress={() => router.push({ pathname: '/collections', params: { seasonal: '1' } })}
          accessibilityRole="link"
          accessibilityLabel={t('tonight.seasonal.seeAllA11y')}
          hitSlop={8}
        >
          <Text style={st.link}>{t('tonight.seasonal.seeAll')}</Text>
        </Pressable>
      </View>
      <Muted>
        {monthName(date)}: {produce.slice(0, 6).map(produceLabel).join(', ')}
        {produce.length > 6 ? t('tonight.seasonal.andMore') : ''}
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
