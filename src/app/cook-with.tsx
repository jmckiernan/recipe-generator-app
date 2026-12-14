// "Cook with these": recipes that use the foods picked on My food, for a
// chosen meal and number of people.

import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAppData, pendingRecipes } from '../state';
import { aiConfigured, generateRecipes } from '../ai/client';
import { itemMatches } from '../domain/inventory';
import { violatesAllergies } from '../domain/taste';
import { minutesLabel } from '../domain/userRecipe';
import type { InventoryItem, Recipe } from '../domain/types';
import { Button, useColors, Card, ExpiryBadge, H2, Input, Muted, Row } from '../components/ui';
import { Grid, Page, SectionTitle, Segmented, useGridColumns, type PressState } from '../components/layout';
import type { TKey } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

type Meal = 'breakfast' | 'lunch' | 'dinner';
const MEALS: { label: TKey; value: Meal }[] = [
  { label: 'common.breakfast', value: 'breakfast' },
  { label: 'common.lunch', value: 'lunch' },
  { label: 'common.dinner', value: 'dinner' },
];

function mealNow(): Meal {
  const h = new Date().getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : 'dinner';
}

/** Built-in and saved recipes suit a meal if tagged for it; untagged ones count as lunch or dinner. */
function suitsMeal(r: Recipe, meal: Meal): boolean {
  const tagged = (['breakfast', 'lunch', 'dinner'] as Meal[]).filter((m) => r.tags.includes(m));
  if (meal === 'breakfast') return tagged.includes('breakfast');
  return tagged.length === 0 || tagged.includes(meal) || (!tagged.includes('breakfast') && meal === 'lunch');
}

const uses = (r: Recipe, food: InventoryItem) => r.ingredients.some((ing) => itemMatches(food, ing.name));

export default function CookWith() {
  const { t } = useT();
  const C = useColors();
  const { ids } = useLocalSearchParams<{ ids?: string }>();
  const data = useAppData();
  const { items, planningProfile, tasteRatings: ratings, allRecipes } = data;
  const wanted = useMemo(() => new Set((ids ?? '').split(',').map(Number)), [ids]);
  const chosen = items.filter((i) => wanted.has(i.id));
  const [meal, setMeal] = useState<Meal>(mealNow);
  const [people, setPeople] = useState(2);
  const [ask, setAsk] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ideas, setIdeas] = useState<Recipe[] | null>(null);
  const cols = useGridColumns(1, 2);

  const matches = useMemo(
    () =>
      allRecipes
        .filter((r) => suitsMeal(r, meal) && !violatesAllergies(r, planningProfile.allergies))
        .map((r) => ({ r, used: chosen.filter((c) => uses(r, c)) }))
        .filter((m) => m.used.length > 0)
        .sort((a, b) => b.used.length - a.used.length || a.r.minutes - b.r.minutes)
        .slice(0, 8),
    [allRecipes, meal, planningProfile.allergies, chosen],
  );

  async function getIdeas() {
    setLoading(true);
    setError('');
    try {
      const res = await generateRecipes({
        inventory: items,
        profile: planningProfile,
        ratings,
        ratedTitles: new Map(allRecipes.map((r) => [r.id, r.title])),
        recentCooks: data.recentCooks,
        filters: { canBuy: 2 },
        request: ask.trim() || undefined,
        mustUse: chosen.map((c) => c.name),
        meal,
        servings: people,
      });
      res.recipes.forEach((r) => pendingRecipes.put(r));
      setIdeas(res.recipes);
      if (!res.recipes.length) setError(t('library.cookWith.noSafe'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  if (!chosen.length) {
    return (
      <Page title={t('library.cookWith.title')}>
        <Card>
          <Muted>{t('library.cookWith.pickFirst')}</Muted>
          <Button label={t('library.cookWith.goToFood')} onPress={() => router.replace('/fridge')} />
        </Card>
      </Page>
    );
  }

  return (
    <Page title={t('library.cookWith.title')} subtitle={chosen.map((c) => c.name).join(', ')} maxWidth={1000}>
      <Card>
        <H2>{t('library.cookWith.using')}</H2>
        <Row>
          {chosen.map((c) => (
            <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.bg, borderRadius: 999, paddingLeft: 12, paddingRight: 4, paddingVertical: 4 }}>
              <Text style={{ color: C.text }}>{c.name}</Text>
              <ExpiryBadge expiresAt={c.expiresAt} estimated={c.expiryEstimated} dateKind={c.dateKind} />
            </View>
          ))}
        </Row>
        <Segmented label={t('library.cookWith.meal')} options={MEALS.map((m) => ({ ...m, label: t(m.label) }))} value={meal} onChange={(m) => { setMeal(m); setIdeas(null); }} />
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('library.cookWith.people')}</Text>
          <Row>
            <Step label="−" onPress={() => setPeople((p) => Math.max(1, p - 1))} />
            <Text style={{ fontSize: 18, fontWeight: '700', color: C.text, minWidth: 28, textAlign: 'center' }}>{people}</Text>
            <Step label="+" onPress={() => setPeople((p) => Math.min(20, p + 1))} />
          </Row>
        </View>
        {aiConfigured() ? (
          <>
            <Input value={ask} onChangeText={setAsk} placeholder={t('library.cookWith.askPlaceholder')} />
            <Button label={loading ? t('library.cookWith.thinking') : ideas ? t('library.cookWith.differentIdeas') : t('library.cookWith.getIdeas')} onPress={getIdeas} disabled={loading} />
          </>
        ) : (
          <Muted>{t('library.cookWith.noAi')}</Muted>
        )}
        {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
      </Card>

      {loading && <ActivityIndicator color={C.primary} />}
      {ideas && ideas.length > 0 && (
        <View style={{ gap: 10 }}>
          <SectionTitle>{t(`library.cookWith.newIdeas.${meal}`)}</SectionTitle>
          <Grid columns={cols}>
            {ideas.map((r) => (
              <RecipeCard key={r.id} r={r} note={r.why} used={chosen.filter((c) => uses(r, c)).map((c) => c.name)} total={chosen.length} />
            ))}
          </Grid>
        </View>
      )}

      <View style={{ gap: 10 }}>
        <SectionTitle>{t('library.cookWith.fromYours')}</SectionTitle>
        {matches.length === 0 ? (
          <Muted>{t(`library.cookWith.noneMatch.${meal}`)}</Muted>
        ) : (
          <Grid columns={cols}>
            {matches.map(({ r, used }) => (
              <RecipeCard key={r.id} r={r} used={used.map((u) => u.name)} total={chosen.length} />
            ))}
          </Grid>
        )}
      </View>
    </Page>
  );
}

function Step({ label, onPress }: { label: string; onPress: () => void }) {
  const { t } = useT();
  const C = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label === '+' ? t('library.cookWith.morePeople') : t('library.cookWith.fewerPeople')}
      style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card }}
    >
      <Text style={{ fontSize: 20, color: C.primary, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

function RecipeCard({ r, used, total, note }: { r: Recipe; used: string[]; total: number; note?: string }) {
  const { t } = useT();
  const C = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: r.id } })}
      style={({ hovered }: PressState) => ({
        backgroundColor: C.card,
        borderRadius: 14,
        padding: 14,
        gap: 6,
        borderWidth: 1,
        borderColor: hovered ? C.primary : C.border,
        flex: 1,
      })}
    >
      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, flexShrink: 1 }}>{r.title}</Text>
        <Text style={{ fontSize: 13, color: C.muted }}>{minutesLabel(r)}</Text>
      </Row>
      <Text style={{ fontSize: 13, color: used.length === total ? C.primary : C.muted, fontWeight: '600' }}>
        {used.length === total
          ? t('library.cookWith.usesAll', { count: total })
          : t('library.cookWith.usesSome', { used: used.length, total, foods: used.join(', ') })}
        {r.servings ? t('library.cookWith.serves', { count: r.servings }) : ''}
      </Text>
      {note ? <Text style={{ color: C.text, fontStyle: 'italic', fontSize: 14 }}>{note}</Text> : null}
    </Pressable>
  );
}
