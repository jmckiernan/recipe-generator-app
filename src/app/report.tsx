// Food report: what you used, what you tossed and why, what's about to go, what
// cooking saved, and suggestions from that history.

import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { buildReport, reasonLabel, TOSS_REASONS, type LogEvent, type Report, type Tip } from '../domain/insights';
import { DEFAULT_TAKEOUT, formatEstimate, itemValue, moneySaved, savingsExplainer, wasteCost } from '../domain/cost';
import { formatMoney, spentByMonth } from '../domain/prices';
import { isUseSoon, placeWord } from '../domain/inventory';
import { SECTIONS } from '../domain/taxonomy';
import type { Location } from '../domain/types';
import { Button, useColors, Card, ExpiryBadge, H2, Muted, Row } from '../components/ui';
import { Columns, Page, SectionTitle } from '../components/layout';
import { localeTag } from '../i18n';
import { useT } from '../i18n/LanguageProvider';
import { useFeatureHidden } from '../sync/usePlan';

const TIP_ICON: Record<Tip['kind'], string> = { 'buy-less': '🛑', 'use-sooner': '⏰', 'keep-stocked': '✅', 'cook-again': '⭐' };
const PLACES: Location[] = ['fridge', 'freezer', 'pantry'];
/** Rows shown in Use these soon before "…and N more". */
const SOON_ROWS = 8;

export default function ReportScreen() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { ratings, allRecipes, items, findRecipe, profile, purchases } = useAppData();
  const [report, setReport] = useState<Report | null>(null);
  const [log, setLog] = useState<repo.LogEntry[]>([]);
  const [cooks, setCooks] = useState<repo.CookEntry[]>([]);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const spendingHidden = useFeatureHidden('spending');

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
  const net = saved.month.saved - waste.month;
  const tossedFoods = report.foods.filter((f) => f.tossed > 0).slice(0, 12);
  const maxTossed = Math.max(1, ...tossedFoods.map((f) => f.tossed));
  const soon = items.filter((i) => isUseSoon(i)).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
  const soonValue = soon.reduce((s, i) => s + itemValue(i), 0);
  const spentMonth = spentByMonth(purchases).month.spent;
  const { trend, why, cooking } = report;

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
            {t('food.report.thisMonth', {
              used: report.month.used,
              tossed: report.month.tossed,
              cost: report.month.tossed > 0 ? t('food.report.ofFood', { amount: formatEstimate(waste.month) }) : '',
            })}
          </Muted>
          {trend && (
            <Text style={{ color: trend.to < trend.from ? C.primary : trend.to > trend.from ? C.danger : C.text, fontWeight: '600' }}>
              {trend.to < trend.from
                ? t('food.report.trendDown', trend)
                : trend.to > trend.from
                  ? t('food.report.trendUp', trend)
                  : t('food.report.trendSame', trend)}
            </Text>
          )}
        </>
      )}
    </Card>
  );

  const useSoon = soon.length > 0 && (
    <Card>
      <H2>{t('food.report.useSoon')}</H2>
      <Muted>{t('food.report.useSoonLead', { amount: formatEstimate(soonValue, soonValue < 10) })}</Muted>
      {soon.slice(0, SOON_ROWS).map((i) => (
        <Row key={i.id} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Row style={{ flexShrink: 1, flexWrap: 'nowrap' }}>
            <Text style={{ color: C.text, flexShrink: 1 }}>{i.name}</Text>
            <ExpiryBadge expiresAt={i.expiresAt} estimated={i.expiryEstimated} dateKind={i.dateKind} />
          </Row>
          <Muted>{formatEstimate(itemValue(i), true)}</Muted>
        </Row>
      ))}
      {soon.length > SOON_ROWS && <Muted>{t('food.report.useSoonMore', { count: soon.length - SOON_ROWS })}</Muted>}
      <Button
        label={t('food.report.findRecipes')}
        kind="secondary"
        onPress={() => router.push({ pathname: '/cook-with', params: { ids: soon.map((i) => i.id).join(',') } })}
      />
    </Card>
  );

  const money = saved.allTime.meals > 0 && (
    <Card>
      <H2>{t('food.report.moneySaved')}</H2>
      <Row style={{ gap: 24 }}>
        <Stat value={formatEstimate(Math.abs(net))} label={net >= 0 ? t('food.report.netAhead') : t('food.report.netBehind')} color={net >= 0 ? C.primary : C.danger} />
        <Stat value={formatEstimate(saved.month.saved)} label={t('food.report.savedMonth')} color={C.text} />
        <Stat value={formatEstimate(saved.allTime.saved)} label={t('food.report.allTime', { count: saved.allTime.meals })} color={C.text} />
      </Row>
      <Muted>{t('food.report.netLine', { saved: formatEstimate(saved.month.saved), wasted: formatEstimate(waste.month) })}</Muted>
      <Muted>
        {savingsExplainer(takeout)} {t('food.report.wastePriced')}
      </Muted>
    </Card>
  );

  // The way to Spending (what receipts add up to, prices you paid). Shown on the free plan too
  // (the page shows its lock): it's how people find it. Left out only when it's switched off for you.
  const spending = !spendingHidden && (
    <Card>
      <H2>{t('food.report.spendingTitle')}</H2>
      <Muted>{spentMonth > 0 ? t('food.report.spendingLead', { amount: formatMoney(spentMonth) }) : t('food.report.spendingEmpty')}</Muted>
      <Pressable onPress={() => router.push('/spending')} accessibilityRole="link">
        <Text style={{ color: C.primary, fontWeight: '600' }}>{`${t('food.report.seeSpending')} ›`}</Text>
      </Pressable>
    </Card>
  );

  const cookingCard = cooking.allTime > 0 && (
    <Card>
      <H2>{t('food.report.cooking')}</H2>
      <Row style={{ gap: 24 }}>
        <Stat value={cooking.month} label={t('food.report.cookedMonth')} color={C.primary} />
        <Stat value={cooking.lastMonth} label={t('food.report.cookedLastMonth')} color={C.text} />
        <Stat value={cooking.allTime} label={t('food.report.cookedAllTime')} color={C.text} />
      </Row>
      {cooking.top.length > 0 && (
        <View style={{ gap: 4 }}>
          <Text style={{ color: C.text, fontWeight: '600' }}>{t('food.report.madeMost')}</Text>
          {cooking.top.map((r) => (
            <Row key={r.recipeId} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <Pressable
                onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: r.recipeId } })}
                accessibilityRole="link"
                style={{ flexShrink: 1 }}
              >
                <Text style={{ color: C.primary }}>{r.title}</Text>
              </Pressable>
              <Muted>{t('food.report.madeTimes', { count: r.count })}</Muted>
            </Row>
          ))}
        </View>
      )}
      {cooking.avg && <Muted>{t('food.report.avgPerMeal', { kcal: cooking.avg.kcal, protein: cooking.avg.protein, count: cooking.avg.meals })}</Muted>}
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

  const reasonsSaid = TOSS_REASONS.filter((r) => why.reasons[r]);
  const whyCard = report.tossed > 0 && (
    <Card>
      <H2>{t('food.report.why')}</H2>
      {why.known === 0 ? (
        <Muted>{t('food.report.noDetailsYet')}</Muted>
      ) : (
        <>
          {why.main && <Text style={{ color: C.text }}>{why.main === 'past-date' ? t('food.report.mainPastDate') : t('food.report.mainBeforeDate')}</Text>}
          {why.pastDate + why.beforeDate > 0 && (
            <View style={{ gap: 3 }}>
              {why.pastDate > 0 && <Bar label={t('food.report.pastDate', { count: why.pastDate })} share={why.pastDate / (why.pastDate + why.beforeDate)} />}
              {why.beforeDate > 0 && <Bar label={t('food.report.beforeDate', { count: why.beforeDate })} share={why.beforeDate / (why.pastDate + why.beforeDate)} />}
            </View>
          )}
          {PLACES.some((p) => why.places[p]) && (
            <Detail
              title={t('food.report.whereKept')}
              text={PLACES.filter((p) => why.places[p])
                .map((p) => t('food.report.placeCount', { count: why.places[p]!, place: placeWord(p) }))
                .join(' · ')}
            />
          )}
          {why.openKnown > 0 && <Muted>{t('food.report.openedShare', { opened: why.opened, total: why.openKnown })}</Muted>}
          {why.whole + why.partUsed > 0 && (
            <Detail
              title={t('food.report.amountLeft')}
              text={[
                why.whole > 0 && t('food.report.allLeft', { count: why.whole }),
                why.partUsed > 0 && t('food.report.partLeft', { count: why.partUsed }),
              ]
                .filter(Boolean)
                .join(' · ')}
            />
          )}
          {reasonsSaid.length > 0 && (
            <Detail title={t('food.report.reasonsSaid')} text={reasonsSaid.map((r) => `${reasonLabel(r)}\u00a0${why.reasons[r]}`).join(' · ')} />
          )}
          {why.known < report.tossed && <Muted>{t('food.report.olderNoDetails', { count: report.tossed - why.known })}</Muted>}
        </>
      )}
    </Card>
  );

  const topSection = report.bySection[0] && SECTIONS.find((s) => s.id === report.bySection[0].section);
  const byKind = report.bySection.length > 0 && (
    <Card>
      <H2>{t('food.report.byKind')}</H2>
      {topSection && report.bySection.length > 1 && report.bySection[0].tossed > report.bySection[1].tossed && (
        <Muted>{t('food.report.byKindLead', { section: topSection.label, percent: report.bySection[0].percent })}</Muted>
      )}
      {report.bySection.map((b) => {
        const s = SECTIONS.find((x) => x.id === b.section);
        return (
          <Bar
            key={b.section}
            label={`${s?.icon ?? ''} ${s?.label ?? b.section}`}
            right={t('food.report.byKindRow', { count: b.tossed, percent: b.percent })}
            share={b.tossed / report.bySection[0].tossed}
          />
        );
      })}
    </Card>
  );

  const wasted = tossedFoods.length > 0 && (
    <Card>
      <H2>{t('food.report.tossedMost')}</H2>
      {tossedFoods.map((f) => (
        <Bar key={f.name} label={f.name} right={t('food.report.tossedUsed', { tossed: f.tossed, used: f.used })} share={f.tossed / maxTossed} />
      ))}
    </Card>
  );

  const history = !empty && (
    <Card>
      <H2>{t('food.report.history')}</H2>
      {log.slice(0, 40).map((e, i) => (
        <Row key={i} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ color: C.text, flexShrink: 1 }}>{e.name}</Text>
          <Text style={{ color: e.outcome === 'tossed' ? C.danger : C.primary, fontSize: 13, flexShrink: 1, textAlign: 'right' }}>
            {historyNote(e, t)} · {new Date(e.loggedAt).toLocaleDateString(localeTag(), { month: 'short', day: 'numeric' })}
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
            {useSoon}
            {money}
            {spending}
            {tips}
            {cookingCard}
          </>
        }
        side={
          <>
            {whyCard}
            {byKind}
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

/** "tossed · half left · Forgot about it" for a History row. */
function historyNote(e: LogEvent, t: ReturnType<typeof useT>['t']): string {
  const parts: string[] = [t(`food.report.outcome.${e.outcome}` as const)];
  if (e.outcome === 'tossed') {
    if (e.qtyLevel === 'half' && (e.count ?? 1) <= 1) parts.push(t('food.report.leftHalf'));
    if (e.qtyLevel === 'little' && (e.count ?? 1) <= 1) parts.push(t('food.report.leftLittle'));
    if (e.reason) parts.push(reasonLabel(e.reason));
  }
  return parts.join(' · ');
}

function Stat({ value, label, color }: { value: number | string; label: string; color: string }) {
  return (
    <View>
      <Text style={{ fontSize: 28, fontWeight: '700', color }}>{value}</Text>
      <Muted>{label}</Muted>
    </View>
  );
}

/** A label, an optional figure on the right, and a bar for its share (0-1). */
function Bar({ label, right, share }: { label: string; right?: string; share: number }) {
  const C = useColors();
  return (
    <View style={{ gap: 3 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ color: C.text }}>{label}</Text>
        {right && <Muted>{right}</Muted>}
      </Row>
      <View style={{ height: 6, backgroundColor: C.bg, borderRadius: 3 }}>
        <View style={{ height: 6, width: `${Math.max(0, Math.min(1, share)) * 100}%`, backgroundColor: C.danger, borderRadius: 3 }} />
      </View>
    </View>
  );
}

function Detail({ title, text }: { title: string; text: string }) {
  const C = useColors();
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ color: C.text, fontWeight: '600' }}>{title}</Text>
      <Muted>{text}</Muted>
    </View>
  );
}
