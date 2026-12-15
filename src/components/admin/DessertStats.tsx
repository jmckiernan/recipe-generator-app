// Admin → Overview → Desserts and baking: are desserts pulling their weight? Who picks
// Dessert, sees and taps "Sweet ways to use it up", turns on the two treats, and what
// share of cooking is desserts and bakes, next to their share of the recipe bank.
// Counts only (supabase/migrations/0018_feature_use.sql); the sums are in
// src/domain/dessertStats.ts.

import { Text, View } from 'react-native';
import type { AdminStats } from '../../sync/adminStats';
import { dessertSummary, type DessertSummary, type FeatureCount, MIN_COOKS, percent } from '../../domain/dessertStats';
import { Card, H2, Muted, useColors } from '../ui';

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const times = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`;

function verdictLine(s: DessertSummary): string {
  const shares = `Desserts and bakes are ${percent(s.cookShare)} of what people cook and ${percent(s.bankShare)} of the recipe bank`;
  switch (s.verdict) {
    case 'no-data':
      return 'Not enough to compare yet.';
    case 'too-early':
      return `Too early to tell: ${s.cooks} of the ${MIN_COOKS} meals cooked needed to compare desserts with the bank.`;
    case 'pulling':
      return `${shares}: they pull their weight, so the bank has room for more.`;
    case 'not-yet':
      return `${shares}: hold the bank's dessert share where it is for now.`;
  }
}

export function DessertStatsCard({ stats }: { stats: AdminStats }) {
  const C = useColors();
  const use = stats.featureUse;
  const bank = stats.dessertBank;
  if (!use && !bank) return null; // a server older than this app
  const features = use?.value?.features;
  const f = (name: string): FeatureCount => features?.[name] ?? { people: 0, uses: 0 };
  const s = dessertSummary(features, bank?.value ?? undefined);
  const since = use?.value?.since;
  const started = since && since > (stats.daily.value?.[0]?.day ?? since) ? since : undefined;

  const rows: { label: string; value: string }[] = features
    ? [
        { label: 'Active people', value: people(s.active) },
        {
          label: 'Picked Dessert on Tonight',
          value: `${people(f('meal_dessert').people)}${s.mealShare !== undefined ? ` (${percent(s.mealShare)} of active)` : ''} · ${times(f('meal_dessert').uses)}`,
        },
        {
          label: 'Sweet ways to use it up',
          value: `seen by ${people(f('sweet_card_seen').people)} · ${f('sweet_card_tap').people} opened a recipe${s.sweetTapShare !== undefined ? ` (${percent(s.sweetTapShare)})` : ''}`,
        },
        { label: 'Weekly treat turned on', value: `${people(f('week_treat').people)} · ${times(f('week_treat').uses)}` },
        { label: 'Make-ahead treat turned on', value: `${people(f('prep_treat').people)} · ${times(f('prep_treat').uses)}` },
        {
          label: 'Cooked ("I made this")',
          value: `${s.dessertCooks} desserts and bakes of ${s.cooks} meals${s.cookShare !== undefined ? ` (${percent(s.cookShare)})` : ''}`,
        },
      ]
    : [];
  if (bank?.value) {
    rows.push({ label: 'Recipe bank', value: `${bank.value.desserts} desserts and bakes of ${bank.value.published} published (${percent(s.bankShare)})` });
  }

  return (
    <Card>
      <H2>Desserts and baking</H2>
      {rows.map((r) => (
        <View
          key={r.label}
          style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, paddingVertical: 4, borderBottomWidth: 1, borderColor: C.border }}
          accessible
          accessibilityLabel={`${r.label}: ${r.value}`}
        >
          <Text style={{ color: C.text, flexShrink: 1 }}>{r.label}</Text>
          <Text style={{ color: C.text, fontWeight: '600' }}>{r.value}</Text>
        </View>
      ))}
      {use && !features && <Muted>{use.note}</Muted>}
      {bank && !bank.value && <Muted>{bank.note}</Muted>}
      {features && <Text style={{ color: C.text, fontSize: 15 }}>{verdictLine(s)}</Text>}
      <Muted>
        Last {stats.windowDays} days{started ? `, counted since ${started}` : ''}. Counts only, for signed-in people: how many used each
        feature and how often, never what they cooked or had. The bank counts published recipes tagged dessert or baking, not their quick or
        high-protein versions.
      </Muted>
    </Card>
  );
}
