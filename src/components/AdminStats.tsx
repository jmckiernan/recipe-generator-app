// Admin → Stats: how the app is doing. Tiles for the headline numbers and a
// 30-day bar chart of daily active people and AI requests, drawn with plain Views
// (works the same on phones and the web, no chart library).

import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { type AdminStats, AI_ROUTE_LABELS, type AiSpend, type DayStats, loadAdminStats, type Metric, money, usd } from '../sync/adminStats';
import { Button, useColors, Card, H2, Muted } from './ui';
import { DessertStatsCard } from './admin/DessertStats';
import { InterestStatsCard } from './admin/InterestStats';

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
    <>
      <Card>
        <H2>Stats</H2>
        {!stats && busy && <ActivityIndicator color={C.primary} />}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
        {stats && <StatsBody stats={stats} />}
        <Button label={busy ? 'Loading…' : 'Refresh'} kind="secondary" onPress={refresh} disabled={busy} />
      </Card>
      {stats && <DessertStatsCard stats={stats} />}
      {stats && <InterestStatsCard stats={stats} />}
    </>
  );
}

function StatsBody({ stats }: { stats: AdminStats }) {
  const C = useColors();
  const today = stats.daily.value?.at(-1);
  // Measured cost once the server records it (ai_calls); the estimate until then.
  const spend = stats.aiSpend30?.value ?? null;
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
      sub: spend
        ? `${money(spend.costUsd)} measured · ${money(spend.avgUsd)} each`
        : stats.ai30.value
          ? `≈ ${usd(stats.ai30.value.estCostUsd)} estimated`
          : undefined,
    },
    {
      label: 'AI cost per person (30 days)',
      m: stats.aiSpend30 ?? { value: null, note: 'Needs the newer server.' },
      value: spend ? money(spend.perPersonUsd) : undefined,
      sub: spend ? `${spend.people} ${spend.people === 1 ? 'person' : 'people'} · most by one: ${money(spend.topPersonUsd)}` : undefined,
    },
    {
      label: 'Paid / free',
      m: stats.plans,
      value: stats.plans.value ? `${stats.plans.value.paid} / ${stats.plans.value.free}` : undefined,
      sub:
        (stats.subscriptions.value ? `${stats.subscriptions.value.active} active subscriptions` : stats.subscriptions.note) +
        (stats.plans.value?.family ? ` · ${stats.plans.value.family} on Family` : '') +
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
          <Chart
            title="AI requests per day"
            days={stats.daily.value}
            pick={(d) => d.aiRequests}
            color={C.warn}
            costNote={spend ? `${money(spend.costUsd)} measured` : `≈ ${usd(stats.daily.value.reduce((n, d) => n + d.aiRequests, 0) * stats.aiCost.perRequestUsd)}`}
          />
        </>
      ) : (
        <Muted>{stats.daily.note}</Muted>
      )}
      {spend && spend.requests > 0 && <SpendByFeature spend={spend} />}
      <Muted>
        Active means at least one AI request or video search that day.{' '}
        {spend
          ? 'AI cost is measured: the token counts Claude sends back with each answer, at list prices, plus 1¢ per web search.'
          : `AI cost is an estimate (${money(stats.aiCost.perRequestUsd)} a request) until the server records real costs: run supabase/migrations/0013_ai_calls.sql.`}{' '}
        Updated {new Date(stats.generatedAt).toLocaleTimeString()}; the server reuses these numbers for {Math.round(stats.cacheSeconds / 60)} minutes.
      </Muted>
    </View>
  );
}

/** Each AI feature's measured cost over the window, costliest first. */
function SpendByFeature({ spend }: { spend: AiSpend }) {
  const C = useColors();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>
        AI cost by feature <Text style={{ fontWeight: '400', color: C.muted }}>· {spend.byModel.map((m) => m.model).join(', ')}</Text>
      </Text>
      {spend.byRoute.map((r) => (
        <View
          key={r.route}
          style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 4, borderBottomWidth: 1, borderColor: C.border }}
          accessible
          accessibilityLabel={`${AI_ROUTE_LABELS[r.route] ?? r.route}: ${r.requests} requests, ${money(r.avgUsd)} each, ${money(r.costUsd)} in all`}
        >
          <Text style={{ flex: 1, color: C.text }}>{AI_ROUTE_LABELS[r.route] ?? r.route}</Text>
          <Text style={{ color: C.muted }}>
            {r.requests} × {money(r.avgUsd)}
            {r.webSearches ? ` · ${r.webSearches} searches` : ''}
          </Text>
          <Text style={{ minWidth: 56, textAlign: 'right', fontWeight: '600', color: C.text }}>{money(r.costUsd)}</Text>
        </View>
      ))}
      {spend.failedCalls > 0 && <Muted>{spend.failedCalls} AI calls errored; any cost they had isn’t counted.</Muted>}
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
  costNote,
}: {
  title: string;
  days: DayStats[];
  pick: (d: DayStats) => number;
  color: string;
  /** Set on the AI chart: the cost of the whole window, shown in place of the total. */
  costNote?: string;
}) {
  const C = useColors();
  const values = days.map(pick);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>
        {title} <Text style={{ fontWeight: '400', color: C.muted }}>· peak {Math.max(0, ...values)}{costNote !== undefined ? ` · ${costNote} over ${days.length} days` : ` · ${total} total`}</Text>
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
