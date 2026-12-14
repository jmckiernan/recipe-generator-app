// Food report: what you used, what you tossed, and suggestions from that history.

import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { buildReport, type Report, type Tip } from '../domain/insights';
import { DEFAULT_TAKEOUT, formatEstimate, moneySaved, savingsExplainer, wasteCost } from '../domain/cost';
import { Button, useColors, Card, H2, Muted, Row } from '../components/ui';
import { Columns, Page, SectionTitle } from '../components/layout';

const TIP_ICON: Record<Tip['kind'], string> = { 'buy-less': '🛑', 'use-sooner': '⏰', 'keep-stocked': '✅', 'cook-again': '⭐' };

export default function ReportScreen() {
  const C = useColors();
  const db = useSQLiteContext();
  const { ratings, allRecipes, items, findRecipe, profile } = useAppData();
  const [report, setReport] = useState<Report | null>(null);
  const [log, setLog] = useState<repo.LogEntry[]>([]);
  const [cooks, setCooks] = useState<repo.CookEntry[]>([]);
  const [added, setAdded] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    (async () => {
      const [l, cooks] = await Promise.all([repo.wasteLog(db), repo.cookLog(db)]);
      if (!alive) return;
      setLog(l);
      setCooks(cooks);
      setReport(buildReport({ log: l, cooks, ratings, titles: new Map(allRecipes.map((r) => [r.id, r.title])) }));
    })().catch(() => {});
    return () => {
      alive = false;
    };
    // Reload when food is used or tossed elsewhere (items change).
  }, [db, ratings, allRecipes, items]);

  async function addToList(name: string) {
    await repo.addToShopping(db, [{ name, reason: 'you always use it' }]);
    setAdded((a) => new Set(a).add(name));
  }

  if (!report) return <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />;

  const empty = report.used + report.tossed === 0;
  const takeout = profile.takeoutPerServing ?? DEFAULT_TAKEOUT;
  const waste = wasteCost(log);
  const saved = moneySaved({ cooks, findRecipe, takeoutPerServing: takeout });
  const tossedFoods = report.foods.filter((f) => f.tossed > 0).slice(0, 12);
  const maxTossed = Math.max(1, ...tossedFoods.map((f) => f.tossed));

  const summary = (
    <Card>
      <H2>So far</H2>
      {empty ? (
        <Muted>Nothing yet. When you mark food as “Used it” or “Tossed” on My food, it shows up here.</Muted>
      ) : (
        <>
          <Row style={{ gap: 24 }}>
            <Stat value={report.used} label="used" color={C.primary} />
            <Stat value={report.tossed} label="tossed" color={C.danger} />
            {report.wastePercent !== undefined && <Stat value={`${100 - report.wastePercent}%`} label="eaten, not wasted" color={C.text} />}
            {report.tossed > 0 && <Stat value={formatEstimate(waste.total)} label="wasted (tossed food)" color={C.danger} />}
          </Row>
          <Muted>
            Last 30 days: {report.last30.used} used, {report.last30.tossed} tossed
            {report.last30.tossed > 0 ? ` (${formatEstimate(waste.last30)} of food)` : ''}.
          </Muted>
        </>
      )}
    </Card>
  );

  const money = saved.allTime.meals > 0 && (
    <Card>
      <H2>💵 Money saved</H2>
      <Row style={{ gap: 24 }}>
        <Stat value={formatEstimate(saved.month.saved)} label="saved this month" color={C.primary} />
        <Stat value={formatEstimate(saved.allTime.saved)} label={`all time, ${saved.allTime.meals} meal${saved.allTime.meals === 1 ? '' : 's'}`} color={C.text} />
      </Row>
      <Muted>{savingsExplainer(takeout)} Wasted food is priced at a typical pack of each item you tossed.</Muted>
    </Card>
  );

  const tips = (
    <View style={{ gap: 10 }}>
      <SectionTitle>Suggestions</SectionTitle>
      {report.tips.length === 0 ? (
        <Muted>
          {empty
            ? 'Suggestions appear once there is some history.'
            : 'No patterns yet. Suggestions show up when something gets tossed twice, or you use something a lot.'}
        </Muted>
      ) : (
        report.tips.map((t) => (
          <Card key={`${t.kind}-${t.subject}`}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: C.text }}>
              {TIP_ICON[t.kind]} {t.title}
            </Text>
            <Muted>{t.detail}</Muted>
            {t.kind === 'keep-stocked' && (
              <Button
                label={added.has(t.subject) ? 'On your list ✓' : 'Add to shopping list'}
                kind="secondary"
                onPress={() => addToList(t.subject)}
                disabled={added.has(t.subject)}
              />
            )}
            {t.kind === 'cook-again' && t.recipeId && (
              <Button label="Open recipe" kind="secondary" onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: t.recipeId! } })} />
            )}
          </Card>
        ))
      )}
    </View>
  );

  const wasted = tossedFoods.length > 0 && (
    <Card>
      <H2>Tossed most</H2>
      {tossedFoods.map((f) => (
        <View key={f.name} style={{ gap: 3 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: C.text }}>{f.name}</Text>
            <Muted>
              {f.tossed} tossed · {f.used} used
            </Muted>
          </Row>
          <View style={{ height: 6, backgroundColor: C.bg, borderRadius: 3 }}>
            <View style={{ height: 6, width: `${(f.tossed / maxTossed) * 100}%`, backgroundColor: C.danger, borderRadius: 3 }} />
          </View>
        </View>
      ))}
    </Card>
  );

  const history = !empty && (
    <Card>
      <H2>History</H2>
      {log.slice(0, 40).map((e, i) => (
        <Row key={i} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ color: C.text, flexShrink: 1 }}>{e.name}</Text>
          <Text style={{ color: e.outcome === 'tossed' ? C.danger : C.primary, fontSize: 13 }}>
            {e.outcome} · {new Date(e.loggedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
          </Text>
        </Row>
      ))}
      {log.length > 40 && <Muted>…and {log.length - 40} earlier</Muted>}
    </Card>
  );

  return (
    <Page title="Food report" subtitle="What you use, what goes to waste, and what to do about it" maxWidth={1100}>
      <Columns
        main={
          <>
            {summary}
            {money}
            {tips}
          </>
        }
        side={
          <>
            {wasted}
            {history}
          </>
        }
      />
      <Pressable onPress={() => router.push('/fridge')} accessibilityRole="link">
        <Text style={{ color: C.primary, fontWeight: '600' }}>Back to My food ›</Text>
      </Pressable>
    </Page>
  );
}

function Stat({ value, label, color }: { value: number | string; label: string; color: string }) {
  return (
    <View>
      <Text style={{ fontSize: 28, fontWeight: '700', color }}>{value}</Text>
      <Muted>{label}</Muted>
    </View>
  );
}
