// Spending: a report on grocery money from your receipts. This month at a glance; a bar
// for each of the last 12 months (tap one to see where it went); spend by kind of food for
// that month or the last 3 / 12 months, against your usual month; the foods and stores the
// money goes to; a few observations from your own data; what tossed food cost by kind; what
// the meals you cooked cost; and the prices you've paid by food, where a misread price can
// be fixed or one typed in. Opened from the sidebar (wide screens), the Food report, and the
// Scan screen after a receipt or order is added. A paid extra (domain/features), apart from
// Groceries vs eating out (components/EatingOut), which has its own switch and starts free:
// a free account sees that card and "Add a meal out", with the lock for the rest.
// The figures come from domain/spendingReport; this screen only draws them.

import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { addTypedPrice, deletePurchase, setPaid } from '../db/prices';
import { formatEstimate, pricesNote } from '../domain/cost';
import { formatMoney, isoDay, parseTypedPrice, type Purchase } from '../domain/prices';
import { mealsCooked, perPound, pricesByFood, spendingSummary, type FoodPrices } from '../domain/spending';
import {
  buildSpendIndex,
  byCategory,
  byStore,
  defaultMonth,
  formatOther,
  groupName,
  lastMonths,
  monthExtremes,
  monthlyAverage,
  monthRows,
  observations,
  observationText,
  sectionName,
  storeDeals,
  topFoods,
  tossedBySection,
  usualText,
  type CategorySpend,
  type ItemDeal,
  type MonthKey,
  type Period,
  type StoreSpend,
} from '../domain/spendingReport';
import { SECTIONS, type SectionId } from '../domain/taxonomy';
import { Button, Card, H2, Input, Muted, Row, useColors } from '../components/ui';
import { Columns, Page, Segmented } from '../components/layout';
import { MonthChart, ShareBar } from '../components/SpendingCharts';
import { PaidLock } from '../components/PaidLock';
import { AddMealOut, EatingOutCard, EatingOutWhere } from '../components/EatingOut';
import { useFeatureBlock, useFeatureLocked } from '../sync/usePlan';
import { localeTag } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

/** Foods listed under Your prices before "Show all". */
const FOOD_ROWS = 25;
/** Foods listed under What you spend the most on. */
const TOP_FOODS = 8;
/** Items listed for each kind of food under Which store is cheaper. */
const DEAL_ROWS = 4;

type PeriodChoice = 'month' | 3 | 12;

export default function SpendingScreen() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { purchases, mealsOut, findRecipe, items, refresh } = useAppData();
  const spendingBlock = useFeatureBlock('spending');
  const locked = spendingBlock !== undefined;
  const eatingOutOpen = !useFeatureLocked('eating_out');
  const [log, setLog] = useState<repo.LogEntry[] | null>(null);
  const [cooks, setCooks] = useState<repo.CookEntry[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<MonthKey | null>(null);
  const [periodChoice, setPeriodChoice] = useState<PeriodChoice>('month');
  const [openSection, setOpenSection] = useState<SectionId | null>(null);
  const [table, setTable] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [l, c] = await Promise.all([repo.wasteLog(db), repo.cookLog(db)]);
      if (!alive) return;
      setLog(l);
      setCooks(c);
    })().catch(() => {});
    return () => {
      alive = false;
    };
    // Reload when food is used or tossed elsewhere, or a price changes.
  }, [db, items, purchases]);

  // One pass over the prices per change (a year of receipts is thousands of lines); the
  // figures below read the index. `day` makes it start over at midnight.
  const day = isoDay(new Date());
  const ix = useMemo(() => buildSpendIndex(purchases, new Date(`${day}T12:00:00`)), [purchases, day]);
  const months = useMemo(() => monthRows(ix), [ix]);
  const average = useMemo(() => monthlyAverage(ix), [ix]);
  const month = picked && ix.months.includes(picked) ? picked : defaultMonth(ix);
  const period = useMemo<Period>(() => (periodChoice === 'month' ? { kind: 'month', month } : { kind: 'last', months: periodChoice }), [periodChoice, month]);
  const categories = useMemo(() => byCategory(ix, period), [ix, period]);
  const foodsTop = useMemo(() => topFoods(ix, period, TOP_FOODS), [ix, period]);
  const stores = useMemo(() => byStore(ix, period), [ix, period]);
  const notes = useMemo(() => (log ? observations(ix, log, new Date(`${day}T12:00:00`)) : []), [ix, log, day]);
  const tossed = useMemo(() => (log ? tossedBySection(log, lastMonths(new Date(`${day}T12:00:00`), 3)) : []), [log, day]);
  const foods = useMemo(() => pricesByFood(purchases), [purchases]);
  const deals = useMemo(() => storeDeals(ix, period), [ix, period]);

  if (locked) {
    // Paid, on the free plan: eating out can still be open. Switched off or blocked: nothing here.
    const eatingOut = spendingBlock === 'paid' && eatingOutOpen;
    return (
      <Page title={t('food.spending.title')} subtitle={t('food.spending.subtitle')} maxWidth={1100}>
        {eatingOut ? (
          <Columns
            main={
              <>
                <EatingOutCard purchases={purchases} meals={mealsOut} onChanged={refresh} lockedRest />
                <EatingOutWhere meals={mealsOut} onChanged={refresh} />
                <Card>
                  <PaidLock feature="spending" hint={t('food.spending.lockedHint')} />
                </Card>
              </>
            }
            side={<AddMealOut onAdded={refresh} />}
          />
        ) : (
          <Card>
            <PaidLock feature="spending" hint={t('food.spending.lockedHint')} />
          </Card>
        )}
      </Page>
    );
  }
  if (!log) return <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />;

  const summary = spendingSummary(purchases, log);
  const meals = mealsCooked(cooks, findRecipe);
  const shown = all ? foods : foods.slice(0, FOOD_ROWS);
  const { month: thisMonth, lastMonth } = summary;
  const hasPrices = foods.length > 0;
  const longMonth = (m: MonthKey) => monthName(m, { month: 'long', year: 'numeric' });

  const start = !hasPrices && (
    <Card>
      <H2>{t('food.spending.emptyTitle')}</H2>
      <Muted>{t('food.spending.emptyBody')}</Muted>
      <Button label={t('food.spending.scanReceipt')} onPress={() => router.push({ pathname: '/scan', params: { mode: 'receipt' } })} />
      <Button label={t('food.spending.readOrder')} kind="secondary" onPress={() => router.push({ pathname: '/scan', params: { mode: 'order' } })} />
    </Card>
  );

  const monthCard = hasPrices && (
    <Card>
      <H2>{t('food.spending.monthTitle')}</H2>
      {thisMonth.spent > 0 ? (
        <>
          <Row style={{ gap: 24 }}>
            <Stat value={formatMoney(thisMonth.spent)} label={t('food.spending.spent')} color={C.text} />
            <Stat value={formatEstimate(summary.wastedMonth)} label={t('food.spending.tossed')} color={summary.wastedMonth > 0 ? C.danger : C.text} />
            {summary.wasteShare !== undefined && <Stat value={`${summary.wasteShare}%`} label={t('food.spending.tossedShare')} color={C.text} />}
          </Row>
          <Muted>
            {t('food.spending.lines', { count: thisMonth.lines })} · {t('food.spending.trips', { count: thisMonth.trips })}
          </Muted>
        </>
      ) : (
        <Muted>{t('food.spending.nothingThisMonth')}</Muted>
      )}
      {lastMonth.spent > 0 && <Muted>{t('food.spending.lastMonth', { amount: formatMoney(lastMonth.spent) })}</Muted>}
    </Card>
  );

  // ---- Month by month ----
  const extremes = monthExtremes(months, ix.thisMonth);
  const monthsCard = hasPrices && (
    <Card>
      <H2>{t('food.spending.report.monthsTitle')}</H2>
      <Muted>{t('food.spending.report.monthsLead')}</Muted>
      <MonthChart
        label={t('food.spending.report.chartLabel')}
        bars={months.map((m) => {
          const amount = formatMoney(m.spent);
          const name = longMonth(m.month);
          return {
            key: m.month,
            short: monthName(m.month, { month: 'short' }),
            value: m.spent,
            label: t(m.month === month ? 'food.spending.report.monthBarSelected' : 'food.spending.report.monthBar', { month: name, amount }),
          };
        })}
        selected={month}
        onSelect={(m) => {
          setPicked(m);
          setPeriodChoice('month');
          setOpenSection(null);
        }}
        average={average?.average}
      />
      {average ? (
        <Muted>
          {t('food.spending.report.average', { amount: formatMoney(average.average), count: average.months })} {t('food.spending.report.averageLine')}
        </Muted>
      ) : (
        <Muted>{t('food.spending.report.noAverage')}</Muted>
      )}
      {extremes && (
        <Muted>
          {t('food.spending.report.highLow', {
            high: longMonth(extremes.most.month),
            highAmount: formatMoney(extremes.most.spent),
            low: longMonth(extremes.least.month),
            lowAmount: formatMoney(extremes.least.spent),
          })}
        </Muted>
      )}
      <Pressable onPress={() => setTable(!table)} accessibilityRole="button" accessibilityState={{ expanded: table }}>
        <Text style={{ color: C.primary, fontWeight: '600' }}>{t(table ? 'food.spending.report.hideTable' : 'food.spending.report.showTable')}</Text>
      </Pressable>
      {table && (
        <View accessibilityRole="list" style={{ gap: 4 }}>
          <TableRow cells={[t('food.spending.report.tableMonth'), t('food.spending.report.tableSpent'), t('food.spending.report.tableTrips')]} header />
          {[...months].reverse().map((m) => (
            <TableRow key={m.month} cells={[longMonth(m.month), formatMoney(m.spent), String(m.trips)]} />
          ))}
        </View>
      )}
    </Card>
  );

  // ---- By kind of food ----
  const maxCategory = Math.max(1, ...categories.categories.map((c) => c.spent));
  const categoryCard = hasPrices && (
    <Card>
      <H2>{t('food.spending.report.categoryTitle')}</H2>
      <Segmented<PeriodChoice>
        label={t('food.spending.report.periodLabel')}
        options={[
          { label: monthName(month, { month: 'short' }), value: 'month' },
          { label: t('food.spending.report.period3'), value: 3 },
          { label: t('food.spending.report.period12'), value: 12 },
        ]}
        value={periodChoice}
        onChange={(v) => {
          setPeriodChoice(v);
          setOpenSection(null);
        }}
      />
      {categories.total > 0 ? (
        <>
          <Muted>
            {period.kind === 'month'
              ? t('food.spending.report.leadMonth', { total: formatMoney(categories.total), month: longMonth(month) })
              : t('food.spending.report.leadPeriod', {
                  total: formatMoney(categories.total),
                  perMonth: formatMoney(categories.total / Math.max(1, categories.monthsWithPrices)),
                })}
            {categories.partial && period.kind === 'month' ? ` ${t('food.spending.report.partial')}` : ''}
          </Muted>
          {categories.categories.map((c) => (
            <CategoryRow
              key={c.section}
              c={c}
              monthly={period.kind !== 'month'}
              partial={period.kind === 'month' && period.month === ix.thisMonth}
              share={c.spent / maxCategory}
              open={openSection === c.section}
              onToggle={() => setOpenSection(openSection === c.section ? null : c.section)}
            />
          ))}
        </>
      ) : (
        <Muted>{t('food.spending.report.noneInPeriod')}</Muted>
      )}
    </Card>
  );

  // ---- Foods and stores ----
  const maxFood = Math.max(1, ...foodsTop.map((f) => f.spent));
  const foodsCard = foodsTop.length > 0 && (
    <Card>
      <H2>{t('food.spending.report.foodsTitle')}</H2>
      {foodsTop.map((f) => (
        <View key={f.key} style={{ gap: 3 }}>
          <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
            <Text style={{ color: C.text, flexShrink: 1 }}>{f.name}</Text>
            <Text style={{ color: C.text }}>{t('food.spending.report.foodRow', { amount: formatMoney(f.spent), share: f.share })}</Text>
          </Row>
          <ShareBar share={f.spent / maxFood} />
          <Muted>{t('food.spending.report.times', { count: f.times })}</Muted>
        </View>
      ))}
    </Card>
  );

  const topStore = [...stores.inStore, ...stores.delivery].filter((r) => r.key !== '').sort((a, b) => b.spent - a.spent)[0];
  const storesCard = (stores.inStore.length > 0 || stores.delivery.length > 0) && (
    <Card>
      <H2>{t('food.spending.report.storesTitle')}</H2>
      {topStore && (
        <Muted>{t('food.spending.report.storesTop', { store: topStore.name, amount: formatMoney(topStore.spent), share: topStore.share })}</Muted>
      )}
      <Muted>{t('food.spending.report.storesLead')}</Muted>
      {stores.inStore.length > 0 && (
        <StoreGroup title={t('food.spending.report.inStore')} total={stores.inStoreTotal} rows={stores.inStore} />
      )}
      {stores.delivery.length > 0 && (
        <StoreGroup title={t('food.spending.report.delivery')} total={stores.deliveryTotal} rows={stores.delivery} />
      )}
    </Card>
  );

  const dealsCard = hasPrices && (
    <Card>
      <H2>{t('food.spending.report.dealsTitle')}</H2>
      <Muted>
        {t('food.spending.report.dealsLead', {
          period:
            period.kind === 'month'
              ? longMonth(period.month)
              : t(period.months === 3 ? 'food.spending.report.period3Words' : 'food.spending.report.period12Words'),
        })}
      </Muted>
      {deals.length === 0 ? (
        <Muted>{t('food.spending.report.dealsEmpty')}</Muted>
      ) : (
        deals.map((d) => (
          <View key={d.section} style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
            <Text style={{ color: C.text, fontWeight: '700' }}>{sectionLabel(d.section)}</Text>
            <Muted>
              {d.winners.length
                ? d.winners.map((w) => t('food.spending.report.dealsWinner', { store: w.name, count: w.wins, total: d.items.length })).join(' · ')
                : t('food.spending.report.dealsNoWinner', { count: d.items.length })}
            </Muted>
            {d.items.slice(0, DEAL_ROWS).map((it) => (
              <DealRow key={`${it.food}|${it.perLb ? 'lb' : it.size ?? ''}`} deal={it} />
            ))}
            {d.items.length > DEAL_ROWS && <Muted>{t('food.spending.report.dealsMore', { count: d.items.length - DEAL_ROWS })}</Muted>}
          </View>
        ))
      )}
    </Card>
  );

  // ---- Habits ----
  const habitsCard = hasPrices && (
    <Card>
      <H2>{t('food.spending.report.habitsTitle')}</H2>
      {notes.length ? (
        notes.map((o, i) => (
          <Row key={i} style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <Text style={{ color: C.muted }}>•</Text>
            <Text style={{ color: C.text, flexShrink: 1 }}>{observationText(o)}</Text>
          </Row>
        ))
      ) : (
        <Muted>{t('food.spending.report.habitsEmpty')}</Muted>
      )}
    </Card>
  );

  const maxTossed = Math.max(1, ...tossed.map((s) => s.cost));
  const tossedCard = hasPrices && (
    <Card>
      <H2>{t('food.spending.report.tossedTitle')}</H2>
      <Muted>{t('food.spending.report.tossedLead')}</Muted>
      {tossed.length ? (
        tossed.map((s) => (
          <View key={s.section} style={{ gap: 3 }}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
              <Text style={{ color: C.text, flexShrink: 1 }}>{sectionLabel(s.section)}</Text>
              <Text style={{ color: C.text }}>{t('food.spending.report.tossedRow', { amount: formatEstimate(s.cost), count: s.count })}</Text>
            </Row>
            <ShareBar share={s.cost / maxTossed} />
          </View>
        ))
      ) : (
        <Muted>{t('food.spending.report.tossedEmpty')}</Muted>
      )}
    </Card>
  );

  const mealsTotal = meals.reduce((s, m) => s + m.batch * m.times, 0);
  const mealsCard = (
    <Card>
      <H2>{t('food.spending.mealsTitle')}</H2>
      {meals.length === 0 ? (
        <Muted>{t('food.spending.mealsEmpty')}</Muted>
      ) : (
        <>
          {meals.map((m) => (
            <Row key={m.recipeId} style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
              <Pressable
                onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: m.recipeId } })}
                accessibilityRole="link"
                style={{ flexShrink: 1 }}
              >
                <Text style={{ color: C.primary, fontWeight: '600' }}>
                  {m.title}
                  {m.times > 1 ? ` ×${m.times}` : ''}
                </Text>
              </Pressable>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ color: C.text }}>{t('food.spending.perServing', { amount: formatEstimate(m.perServing, true) })}</Text>
                <Muted>{t('food.spending.batch', { amount: formatEstimate(m.batch, true), count: m.servings })}</Muted>
              </View>
            </Row>
          ))}
          <Muted>{t('food.spending.mealsTotal', { amount: formatEstimate(mealsTotal) })}</Muted>
        </>
      )}
    </Card>
  );

  const pricesCard = hasPrices && (
    <Card>
      <H2>{t('food.spending.pricesTitle')}</H2>
      <Muted>{t('food.spending.pricesLead')}</Muted>
      {shown.map((f) => (
        <FoodRow
          key={f.key}
          food={f}
          open={open === f.key}
          onToggle={() => setOpen(open === f.key ? null : f.key)}
          onChanged={refresh}
        />
      ))}
      {!all && foods.length > FOOD_ROWS && (
        <Pressable onPress={() => setAll(true)} accessibilityRole="button">
          <Text style={{ color: C.primary, fontWeight: '600' }}>{t('food.spending.showAll', { count: foods.length })}</Text>
        </Pressable>
      )}
    </Card>
  );

  const typed = months.reduce((s, m) => s + m.typed, 0);
  const about = (
    <Card>
      <H2>{t('food.spending.aboutTitle')}</H2>
      <Muted>{t('food.spending.report.coverage')}</Muted>
      <Muted>{t('food.spending.beforeTax')}</Muted>
      {typed > 0 && <Muted>{t('food.spending.report.typedCount', { count: typed })}</Muted>}
      {ix.other.length > 0 && (
        <Muted>
          {t('food.spending.report.notCounted', {
            list: ix.other.map((o) => t('food.spending.report.currencyLine', { count: o.lines, currency: o.currency, amount: formatOther(o) })).join('; '),
          })}
        </Muted>
      )}
      <Muted>{pricesNote()}</Muted>
    </Card>
  );

  return (
    <Page title={t('food.spending.title')} subtitle={t('food.spending.subtitle')} maxWidth={1100}>
      <Columns
        main={
          <>
            {start}
            {monthCard}
            {eatingOutOpen && <EatingOutCard purchases={purchases} meals={mealsOut} onChanged={refresh} />}
            {monthsCard}
            {categoryCard}
            {eatingOutOpen && <EatingOutWhere meals={mealsOut} onChanged={refresh} />}
            {habitsCard}
            {mealsCard}
            {pricesCard}
          </>
        }
        side={
          <>
            {foodsCard}
            {storesCard}
            {dealsCard}
            {tossedCard}
            {eatingOutOpen && <AddMealOut onAdded={refresh} />}
            <AddPrice onAdded={refresh} />
            {about}
          </>
        }
      />
      <Pressable onPress={() => router.push('/report')} accessibilityRole="link">
        <Text style={{ color: C.primary, fontWeight: '600' }}>{t('food.spending.back')}</Text>
      </Pressable>
    </Page>
  );
}

/** "🥩 Meat" in the app's language. */
function sectionLabel(id: SectionId): string {
  const icon = SECTIONS.find((s) => s.id === id)?.icon ?? '';
  return `${icon} ${sectionName(id)}`.trim();
}

/** A kind of food: what it cost and its share, against your usual month; tap for its groups. */
function CategoryRow({
  c,
  monthly,
  partial,
  share,
  open,
  onToggle,
}: {
  c: CategorySpend;
  monthly: boolean;
  /** This month, which isn't over: no "less than usual". */
  partial: boolean;
  share: number;
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useT();
  const C = useColors();
  const amount = formatMoney(c.spent);
  const compare = monthly ? t('food.spending.report.perMonth', { amount: formatMoney(c.perMonth) }) : usualText(c, partial);
  return (
    <View style={{ gap: 4 }}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[t('food.spending.report.categoryA11y', { section: sectionName(c.section), amount, share: c.share }), compare].filter(Boolean).join('. ')}
        style={{ gap: 3 }}
      >
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
          <Text style={{ color: C.text, fontWeight: '600', flexShrink: 1 }}>
            {open ? '▾' : '▸'} {sectionLabel(c.section)}
          </Text>
          <Text style={{ color: C.text }}>{t('food.spending.report.categoryRow', { amount, share: c.share })}</Text>
        </Row>
        <ShareBar share={share} />
        {compare ? <Muted>{compare}</Muted> : null}
      </Pressable>
      {open &&
        c.groups.map((g) => (
          <View key={g.group} style={{ paddingLeft: 16, gap: 2 }}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
              <Text style={{ color: C.text, flexShrink: 1 }}>{groupName(g.group)}</Text>
              <Muted>{t('food.spending.report.categoryRow', { amount: formatMoney(g.spent), share: g.share })}</Muted>
            </Row>
            <ShareBar share={g.share / 100} height={4} />
          </View>
        ))}
    </View>
  );
}

/** In the store, or delivery: each store's spend, trips and what a trip comes to. */
function StoreGroup({ title, total, rows }: { title: string; total: number; rows: StoreSpend[] }) {
  const { t } = useT();
  const C = useColors();
  const max = Math.max(1, ...rows.map((r) => r.spent));
  return (
    <View style={{ gap: 6 }}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
        <Text style={{ color: C.text, fontWeight: '700' }}>{title}</Text>
        <Text style={{ color: C.text, fontWeight: '700' }}>{formatMoney(total)}</Text>
      </Row>
      {rows.map((r) => (
        <View key={r.key} style={{ gap: 3 }}>
          <Text style={{ color: C.text }}>{r.name || t('food.spending.report.noStore')}</Text>
          <ShareBar share={r.spent / max} />
          <Muted>{t('food.spending.report.storeRow', { amount: formatMoney(r.spent), count: r.trips, perTrip: formatMoney(r.perTrip) })}</Muted>
        </View>
      ))}
    </View>
  );
}

/** One item compared between stores: each store's price, cheapest first, and how much less the cheapest is. */
function DealRow({ deal }: { deal: ItemDeal }) {
  const { t } = useT();
  const C = useColors();
  const unit = deal.perLb ? t('food.spending.report.dealPerLb') : deal.size;
  const price = (n: number) => (deal.perLb ? `${formatMoney(n)}/lb` : formatMoney(n));
  const cheapest = deal.stores[0];
  return (
    <View style={{ gap: 2, paddingLeft: 8 }}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
        <Text style={{ color: C.text, flexShrink: 1 }}>{[deal.name, unit].filter(Boolean).join(' · ')}</Text>
        <Text style={{ color: C.text, fontWeight: '600' }}>
          {deal.verdict === 'cheaper'
            ? t('food.spending.report.dealSave', { pct: deal.savePct ?? 0, store: cheapest.name })
            : t(deal.verdict === 'same' ? 'food.spending.report.dealSame' : 'food.spending.report.dealFew')}
        </Text>
      </Row>
      <Muted>
        {deal.stores
          .map((s) => {
            const notes = [s.delivery ? t('food.spending.report.dealDelivery') : '', s.prices === 1 ? t('food.spending.report.dealOnePrice') : ''].filter(Boolean);
            const line = t('food.spending.report.dealPrice', { store: s.name, price: price(s.price) });
            return notes.length ? `${line} (${notes.join(', ')})` : line;
          })
          .join('; ')}
      </Muted>
    </View>
  );
}

/** A row of the month table. */
function TableRow({ cells, header }: { cells: string[]; header?: boolean }) {
  const C = useColors();
  return (
    <View accessibilityRole={header ? 'header' : undefined} style={{ flexDirection: 'row', gap: 8, borderBottomWidth: header ? 1 : 0, borderBottomColor: C.border }}>
      {cells.map((c, i) => (
        <Text key={i} style={{ flex: i === 0 ? 2 : 1, textAlign: i === 0 ? 'left' : 'right', color: header ? C.muted : C.text, fontWeight: header ? '600' : '400' }}>
          {c}
        </Text>
      ))}
    </View>
  );
}

/** "Dec", "December 2026" for a month, in the app's language. */
function monthName(m: MonthKey, opts: Intl.DateTimeFormatOptions): string {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString(localeTag(), opts);
}

/** One food under Your prices: what you paid last and how that compares; tap for every purchase. */
function FoodRow({ food, open, onToggle, onChanged }: { food: FoodPrices; open: boolean; onToggle: () => void; onChanged: () => Promise<void> }) {
  const { t } = useT();
  const C = useColors();
  const last = food.purchases[0];
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
          <Text style={{ color: C.text, fontWeight: '600', flexShrink: 1 }}>{food.name}</Text>
          <Text style={{ color: C.text }}>{paidLabel(last, t)}</Text>
        </Row>
        <Muted>{[compared(food, t), last.store, dayLabel(last.boughtAt)].filter(Boolean).join(' · ')}</Muted>
      </Pressable>
      {open && food.purchases.map((p) => <PurchaseRow key={p.uid} p={p} onChanged={onChanged} />)}
    </View>
  );
}

/** One purchase, opened from its food: fix what it cost, or take it out. */
function PurchaseRow({ p, onChanged }: { p: Purchase; onChanged: () => Promise<void> }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const [text, setText] = useState(p.paid.toFixed(2));
  const [busy, setBusy] = useState(false);
  const value = parseTypedPrice(text);
  const changed = value !== undefined && value > 0 && Math.abs(value - p.paid) >= 0.005;

  async function save() {
    if (!changed || value === undefined) return;
    setBusy(true);
    try {
      await setPaid(db, p.uid, value);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deletePurchase(db, p.uid);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  const per = perPound(p);
  const details = [
    dayLabel(p.boughtAt),
    p.store,
    p.brand,
    p.size,
    p.count > 1 ? t('food.spending.count', { count: p.count }) : undefined,
    p.weightLb ? t('food.spending.weight', { lb: String(p.weightLb), price: per ? formatMoney(per) : '' }) : undefined,
    p.source === 'typed' ? t('food.spending.typed') : undefined,
  ].filter(Boolean);
  return (
    <View style={{ gap: 6, paddingLeft: 12 }}>
      <Muted>{details.join(' · ')}</Muted>
      <Row style={{ gap: 8, alignItems: 'center' }}>
        <Input
          value={text}
          onChangeText={setText}
          onSubmitEditing={save}
          keyboardType="decimal-pad"
          inputMode="decimal"
          accessibilityLabel={t('food.spending.priceOf', { name: p.name })}
          style={{ width: 96 }}
        />
        {changed && <Button label={t('food.spending.savePrice')} onPress={save} busy={busy} />}
        <Pressable onPress={remove} disabled={busy} accessibilityRole="button" accessibilityLabel={t('food.spending.removeOf', { name: p.name })}>
          <Text style={{ color: C.danger }}>{t('food.spending.remove')}</Text>
        </Pressable>
      </Row>
    </View>
  );
}

/** Type in what something cost: bought without a receipt, or from a receipt you didn't scan. */
function AddPrice({ onAdded }: { onAdded: () => Promise<void> }) {
  const { t } = useT();
  const db = useSQLiteContext();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [size, setSize] = useState('');
  const [store, setStore] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');
  const paid = parseTypedPrice(price);
  const ready = name.trim().length > 0 && paid !== undefined && paid > 0;

  async function add() {
    if (!ready || paid === undefined) return;
    setBusy(true);
    try {
      await addTypedPrice(db, { name, paid, size, store });
      await onAdded();
      setSaved(t('food.spending.added', { name: name.trim(), amount: formatMoney(paid) }));
      setName('');
      setPrice('');
      setSize('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <H2>{t('food.spending.addTitle')}</H2>
      <Muted>{t('food.spending.addLead')}</Muted>
      <Input value={name} onChangeText={setName} placeholder={t('food.spending.namePlaceholder')} accessibilityLabel={t('food.spending.nameLabel')} />
      <Row style={{ gap: 8, flexWrap: 'nowrap' }}>
        <Input
          value={price}
          onChangeText={setPrice}
          placeholder={t('food.spending.pricePlaceholder')}
          accessibilityLabel={t('food.spending.priceLabel')}
          keyboardType="decimal-pad"
          inputMode="decimal"
          style={{ flex: 1, minWidth: 0 }}
        />
        <Input
          value={size}
          onChangeText={setSize}
          placeholder={t('food.spending.sizePlaceholder')}
          accessibilityLabel={t('food.spending.sizeLabel')}
          style={{ flex: 1, minWidth: 0 }}
        />
      </Row>
      <Input value={store} onChangeText={setStore} placeholder={t('food.spending.storePlaceholder')} accessibilityLabel={t('food.spending.storeLabel')} />
      <Button label={t('food.spending.addButton')} onPress={add} disabled={!ready} busy={busy} />
      {saved ? <Muted>{saved}</Muted> : null}
    </Card>
  );
}

function Stat({ value, label, color }: { value: string; label: string; color: string }) {
  return (
    <View>
      <Text style={{ fontSize: 28, fontWeight: '700', color }}>{value}</Text>
      <Muted>{label}</Muted>
    </View>
  );
}

type T = ReturnType<typeof useT>['t'];

/** "$3.49", or "$5.98 for 2". */
function paidLabel(p: Purchase, t: T): string {
  return p.count > 1 ? t('food.spending.paidFor', { amount: formatMoney(p.paid), count: p.count }) : formatMoney(p.paid);
}

/**
 * How your price for this food compares with typical, or nothing when there's no recent
 * one or no real typical price to hold it against (a food the table doesn't list).
 */
function compared(f: FoodPrices, t: T): string | undefined {
  if (!f.yours?.comparable) return undefined;
  const pct = Math.round((f.yours.factor - 1) * 100);
  if (Math.abs(pct) < 5) return t('food.spending.aboutTypical');
  return pct < 0 ? t('food.spending.belowTypical', { pct: String(-pct) }) : t('food.spending.aboveTypical', { pct: String(pct) });
}

/** "Dec 3" for a YYYY-MM-DD day, in local time. */
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(localeTag(), { month: 'short', day: 'numeric' });
}
