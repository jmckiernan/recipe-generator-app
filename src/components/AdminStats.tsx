// Admin → Stats: how the app is doing. Tiles for the headline numbers and a
// 30-day bar chart of daily active people and AI requests, drawn with plain Views
// (works the same on phones and the web, no chart library).

import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { type AdminStats, type DayStats, loadAdminStats, type Metric, usd } from '../sync/adminStats';
import { Button, useColors, Card, H2, Muted } from './ui';

export function AdminStatsSection() {
  const C = useColors();
  const [stats, setStats] = useState<AdminStats>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(true);
  // Bumped by Refresh; each value loads once.
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    loadAdminStats()
      .then((s) => {
        if (!alive) return;
        setStats(s);
        setError(undefined);
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [round]);

  const refresh = () => {
    setBusy(true);
    setRound((r) => r + 1);
  };

  return (
    <Card>
      <H2>Stats</H2>
      {!stats && busy && <ActivityIndicator color={C.primary} />}
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      {stats && <StatsBody stats={stats} />}
      <Button label={busy ? 'Loading…' : 'Refresh'} kind="secondary" onPress={refresh} disabled={busy} />
    </Card>
  );
}

function StatsBody({ stats }: { stats: AdminStats }) {
  const C = useColors();
  const today = stats.daily.value?.at(-1);
  const tiles: { label: string; m: Metric<unknown>; value?: string; sub?: string }[] = [
    {
      label: 'Sign-ups',
      m: stats.signups,
      value: stats.signups.value ? String(stats.signups.value.total) : undefined,
      sub: stats.signups.value ? `+${stats.signups.value.last7} in 7 days · +${stats.signups.value.last30} in 30` : undefined,
    },
    {
      label: 'Active today',
      m: stats.daily,
      value: today ? String(today.activeUsers) : undefined,
      sub: stats.daily.value ? `avg ${avg(stats.daily.value.slice(-7).map((d) => d.activeUsers))} over 7 days` : undefined,
    },
    {
      label: 'AI requests (30 days)',
      m: stats.ai30,
      value: stats.ai30.value ? String(stats.ai30.value.requests) : undefined,
      sub: stats.ai30.value ? `≈ ${usd(stats.ai30.value.estCostUsd)} estimated` : undefined,
    },
    {
      label: 'Paid / free',
      m: stats.plans,
      value: stats.plans.value ? `${stats.plans.value.paid} / ${stats.plans.value.free}` : undefined,
      sub:
        (stats.subscriptions.value ? `${stats.subscriptions.value.active} active subscriptions` : stats.subscriptions.note) +
        (stats.plans.value?.viaInvite ? ` · ${stats.plans.value.viaInvite} on a free week from an invite` : '') +
        (stats.plans.value?.viaGift ? ` · ${stats.plans.value.viaGift} on time you gave` : ''),
    },
    {
      label: 'Households',
      m: stats.households,
      value: stats.households.value ? String(stats.households.value.households) : undefined,
      sub: stats.households.value ? `${stats.households.value.members} members` : undefined,
    },
    {
      label: 'Recipe bank',
      m: stats.recipeBank,
      value: stats.recipeBank.value ? String(stats.recipeBank.value.total) : undefined,
      sub: stats.recipeBank.value ? `${stats.recipeBank.value.published} published · ${stats.recipeBank.value.draft} drafts` : undefined,
    },
  ];

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {tiles.map((t) => (
          <Tile key={t.label} label={t.label} value={t.value} sub={t.m.value === null ? t.m.note : t.sub} />
        ))}
      </View>
      {stats.daily.value ? (
        <>
          <Chart title="Daily active people" days={stats.daily.value} pick={(d) => d.activeUsers} color={C.primary} />
          <Chart title="AI requests per day" days={stats.daily.value} pick={(d) => d.aiRequests} color={C.warn} perRequestUsd={stats.aiCost.perRequestUsd} />
        </>
      ) : (
        <Muted>{stats.daily.note}</Muted>
      )}
      <Muted>
        Active means at least one AI request or video search that day. Cost is an estimate: ${stats.aiCost.perRequestUsd.toFixed(3)} a request (
        {stats.aiCost.tokensPerRequest.input.toLocaleString()} tokens in, {stats.aiCost.tokensPerRequest.output.toLocaleString()} out); the Claude
        Console has the real bill. Updated {new Date(stats.generatedAt).toLocaleTimeString()}; the server reuses these numbers for{' '}
        {Math.round(stats.cacheSeconds / 60)} minutes.
      </Muted>
    </View>
  );
}

const avg = (ns: number[]) => (ns.length ? Math.round((ns.reduce((a, b) => a + b, 0) / ns.length) * 10) / 10 : 0);

/** A small number with its label (also used by Admin → Revenue). */
export function Tile({ label, value, sub }: { label: string; value?: string; sub?: string }) {
  const C = useColors();
  return (
    <View
      style={{ flexGrow: 1, flexBasis: 150, minWidth: 140, padding: 12, borderRadius: 12, backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, gap: 2 }}
      accessible
      accessibilityLabel={`${label}: ${value ?? 'not available'}${sub ? `, ${sub}` : ''}`}
    >
      <Text style={{ fontSize: 13, color: C.muted }}>{label}</Text>
      <Text style={{ fontSize: 24, fontWeight: '700', color: value ? C.text : C.muted }}>{value ?? '—'}</Text>
      {sub && <Text style={{ fontSize: 12, color: C.muted }}>{sub}</Text>}
    </View>
  );
}

const CHART_H = 110;

function Chart({
  title,
  days,
  pick,
  color,
  perRequestUsd,
}: {
  title: string;
  days: DayStats[];
  pick: (d: DayStats) => number;
  color: string;
  /** Set on the AI chart: shows the estimated cost of the whole window. */
  perRequestUsd?: number;
}) {
  const C = useColors();
  const values = days.map(pick);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>
        {title} <Text style={{ fontWeight: '400', color: C.muted }}>· peak {Math.max(0, ...values)}{perRequestUsd !== undefined ? ` · ≈ ${usd(total * perRequestUsd)} over ${days.length} days` : ` · ${total} total`}</Text>
      </Text>
      <View
        style={{ height: CHART_H, flexDirection: 'row', alignItems: 'flex-end', gap: 2, borderBottomWidth: 1, borderColor: C.border }}
        accessible
        accessibilityLabel={`${title}, last ${days.length} days: ${values.join(', ')}`}
      >
        {days.map((d, i) => (
          <View key={d.day} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
            <View
              style={{
                height: values[i] ? Math.max(2, (values[i] / max) * CHART_H) : 0,
                backgroundColor: color,
                borderTopLeftRadius: 2,
                borderTopRightRadius: 2,
                opacity: i === days.length - 1 ? 1 : 0.8,
              }}
            />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 11, color: C.muted }}>{shortDay(days[0]?.day)}</Text>
        <Text style={{ fontSize: 11, color: C.muted }}>{shortDay(days.at(-1)?.day)}</Text>
      </View>
    </View>
  );
}

function shortDay(day?: string) {
  if (!day) return '';
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
