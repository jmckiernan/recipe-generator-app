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
import { localeTag } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

const TIP_ICON: Record<Tip['kind'], string> = { 'buy-less': '🛑', 'use-sooner': '⏰', 'keep-stocked': '✅', 'cook-again': '⭐' };

export default function ReportScreen() {
  const { t } = useT();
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
    await repo.addToShopping(db, [{ name, reason: t('food.report.listReason') }]);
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
      <H2>{t('food.report.soFar')}</H2>
      {empty ? (
        <Muted>{t('food.report.empty')}</Muted>
      ) : (
        <>
          <Row style={{ gap: 24 }}>
            <Stat value={report.used} label={t('food.report.used')} color={C.primary} />
            <Stat value={report.tossed} label={t('food.report.tossed')} color={C.danger} />
            {report.wastePercent !== undefined && <Stat value={`${100 - report.wastePercent}%`} label={t('food.report.eatenNotWasted')} color={C.text} />}
            {report.tossed > 0 && <Stat value={formatEstimate(waste.total)} label={t('food.report.wasted')} color={C.danger} />}
          </Row>
          <Muted>
            {t('food.report.last30', {
              used: report.last30.used,
              tossed: report.last30.tossed,
              cost: report.last30.tossed > 0 ? t('food.report.ofFood', { amount: formatEstimate(waste.last30) }) : '',
            })}
          </Muted>
        </>
      )}
    </Card>
  );

  const money = saved.allTime.meals > 0 && (
    <Card>
      <H2>{t('food.report.moneySaved')}</H2>
      <Row style={{ gap: 24 }}>
        <Stat value={formatEstimate(saved.month.saved)} label={t('food.report.savedMonth')} color={C.primary} />
        <Stat value={formatEstimate(saved.allTime.saved)} label={t('food.report.allTime', { count: saved.allTime.meals })} color={C.text} />
      </Row>
      <Muted>
        {savingsExplainer(takeout)} {t('food.report.wastePriced')}
      </Muted>
    </Card>
  );

  const tips = (
    <View style={{ gap: 10 }}>
      <SectionTitle>{t('food.report.suggestions')}</SectionTitle>
      {report.tips.length === 0 ? (
        <Muted>{empty ? t('food.report.noHistory') : t('food.report.noPatterns')}</Muted>
      ) : (
        report.tips.map((tip) => (
          <Card key={`${tip.kind}-${tip.subject}`}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: C.text }}>
              {TIP_ICON[tip.kind]} {tip.title}
            </Text>
            <Muted>{tip.detail}</Muted>
            {tip.kind === 'keep-stocked' && (
              <Button
                label={added.has(tip.subject) ? t('food.report.onList') : t('food.report.addToList')}
                kind="secondary"
                onPress={() => addToList(tip.subject)}
                disabled={added.has(tip.subject)}
              />
            )}
            {tip.kind === 'cook-again' && tip.recipeId && (
              <Button label={t('food.report.openRecipe')} kind="secondary" onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: tip.recipeId! } })} />
            )}
          </Card>
        ))
      )}
    </View>
  );

  const wasted = tossedFoods.length > 0 && (
    <Card>
      <H2>{t('food.report.tossedMost')}</H2>
      {tossedFoods.map((f) => (
        <View key={f.name} style={{ gap: 3 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: C.text }}>{f.name}</Text>
            <Muted>{t('food.report.tossedUsed', { tossed: f.tossed, used: f.used })}</Muted>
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
      <H2>{t('food.report.history')}</H2>
      {log.slice(0, 40).map((e, i) => (
        <Row key={i} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ color: C.text, flexShrink: 1 }}>{e.name}</Text>
          <Text style={{ color: e.outcome === 'tossed' ? C.danger : C.primary, fontSize: 13 }}>
            {t(`food.report.outcome.${e.outcome}` as const)} · {new Date(e.loggedAt).toLocaleDateString(localeTag(), { month: 'short', day: 'numeric' })}
          </Text>
        </Row>
      ))}
      {log.length > 40 && <Muted>{t('food.report.earlier', { count: log.length - 40 })}</Muted>}
    </Card>
  );

  return (
    <Page title={t('food.report.title')} subtitle={t('food.report.subtitle')} maxWidth={1100}>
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
        <Text style={{ color: C.primary, fontWeight: '600' }}>{t('food.report.back')}</Text>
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
