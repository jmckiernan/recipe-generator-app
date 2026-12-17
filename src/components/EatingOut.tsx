// Eating out on the Spending page: groceries next to meals out this month and over the
// last 12 months, the share of food money that went to eating out and which way it's
// heading, the recent meals out (fix a total or take one out), and "Add a meal out".
// Its own feature (domain/features 'eating_out'), free to start with, so free accounts
// see this part of Spending while the rest of the page is paid.
// The figures come from domain/mealsOut; this only draws them.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { addMealOut, deleteMealOut, setMealTotal } from '../db/mealsOut';
import { formatMoney, isoDay, parseTypedPrice, receiptDate, type Purchase } from '../domain/prices';
import {
  foodMonths,
  MEAL_CATEGORIES,
  MEAL_HOWS,
  mealCounts,
  mealsByPlace,
  otherCurrencyMeals,
  shareTrend,
  type MealCategory,
  type MealHow,
  type MealOut,
  type PlaceSpend,
} from '../domain/mealsOut';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from './ui';
import { PairChart, ShareBar } from './SpendingCharts';
import { Segmented } from './layout';
import { lastMonths, monthKey } from '../domain/spendingReport';
import { localeTag } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

/** "Dec", "December 2026" for a month, in the app's language. */
function monthName(m: string, opts: Intl.DateTimeFormatOptions): string {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString(localeTag(), opts);
}

/** "Dec 3" for a YYYY-MM-DD day, in local time. */
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(localeTag(), { month: 'short', day: 'numeric' });
}

/** Groceries vs eating out: this month, the trend, the last 12 months, and the recent meals out. */
export function EatingOutCard({
  purchases,
  meals,
  onChanged,
  lockedRest,
}: {
  purchases: Purchase[];
  meals: MealOut[];
  onChanged: () => Promise<void>;
  /** The rest of Spending is paid and this account is free: say so here. */
  lockedRest?: boolean;
}) {
  const { t } = useT();
  const C = useColors();
  const [table, setTable] = useState(false);
  const day = isoDay(new Date());
  const rows = useMemo(() => foodMonths(purchases, meals, new Date(`${day}T12:00:00`)), [purchases, meals, day]);
  const trend = useMemo(() => shareTrend(rows), [rows]);
  const others = useMemo(() => otherCurrencyMeals(meals), [meals]);
  const now = rows[rows.length - 1];
  // The chart starts at the first month with anything in it, so a new account isn't a row of empty months.
  const first = rows.findIndex((r) => r.groceries > 0 || r.eatingOut > 0);
  const chartRows = first < 0 ? [] : rows.slice(first);

  return (
    <Card>
      <H2>{t('food.spending.eatingOut.title')}</H2>
      <Muted>{lockedRest ? t('food.spending.eatingOut.lockedLead') : t('food.spending.eatingOut.lead')}</Muted>
      {now && (now.groceries > 0 || now.eatingOut > 0) ? (
        <>
          <Row style={{ gap: 24 }}>
            <Stat value={formatMoney(now.groceries)} label={t('food.spending.eatingOut.groceries')} color={C.primary} />
            <Stat value={formatMoney(now.eatingOut)} label={t('food.spending.eatingOut.eatingOut')} color={C.warn} />
            {now.share !== undefined && <Stat value={`${now.share}%`} label={t('food.spending.eatingOut.share')} color={C.text} />}
          </Row>
          {now.meals > 0 && <Muted>{t('food.spending.eatingOut.mealsCount', { count: now.meals })}</Muted>}
        </>
      ) : (
        <Muted>{meals.length ? t('food.spending.eatingOut.nothingThisMonth') : t('food.spending.eatingOut.noneYet')}</Muted>
      )}
      {trend && (
        <Text style={{ color: trend.direction === 'down' ? C.primary : C.text, fontWeight: '600' }}>
          {t(
            trend.direction === 'down'
              ? 'food.spending.eatingOut.trendDown'
              : trend.direction === 'up'
                ? 'food.spending.eatingOut.trendUp'
                : 'food.spending.eatingOut.trendSame',
            { before: trend.before, months: trend.months },
          )}
        </Text>
      )}
      {chartRows.length > 1 && meals.length > 0 && (
        <>
          <PairChart
            label={t('food.spending.eatingOut.chartLabel')}
            legend={[t('food.spending.eatingOut.legendGroceries'), t('food.spending.eatingOut.legendEatingOut')]}
            bars={chartRows.map((r) => ({
              key: r.month,
              short: monthName(r.month, { month: 'short' }),
              label: t('food.spending.eatingOut.barLabel', {
                month: monthName(r.month, { month: 'long', year: 'numeric' }),
                groceries: formatMoney(r.groceries),
                eatingOut: formatMoney(r.eatingOut),
              }),
              a: r.groceries,
              b: r.eatingOut,
            }))}
          />
          <Pressable onPress={() => setTable(!table)} accessibilityRole="button" accessibilityState={{ expanded: table }}>
            <Text style={{ color: C.primary, fontWeight: '600' }}>
              {t(table ? 'food.spending.eatingOut.hideTable' : 'food.spending.eatingOut.showTable')}
            </Text>
          </Pressable>
          {table && (
            <View>
              <TableRow
                cells={[
                  t('food.spending.eatingOut.tableMonth'),
                  t('food.spending.eatingOut.tableGroceries'),
                  t('food.spending.eatingOut.tableEatingOut'),
                  t('food.spending.eatingOut.tableShare'),
                ]}
                header
              />
              {[...chartRows].reverse().map((r) => (
                <TableRow
                  key={r.month}
                  cells={[
                    monthName(r.month, { month: 'long', year: 'numeric' }),
                    formatMoney(r.groceries),
                    formatMoney(r.eatingOut),
                    r.share === undefined ? '' : `${r.share}%`,
                  ]}
                />
              ))}
            </View>
          )}
        </>
      )}
      {meals.length > 0 && <Muted>{t('food.spending.eatingOut.inclTax')}</Muted>}
      {others.length > 0 && (
        <Muted>{t('food.spending.eatingOut.otherCurrency', { count: others.reduce((s, o) => s + o.meals, 0) })}</Muted>
      )}
    </Card>
  );
}

type PeriodChoice = 'month' | 3 | 12;

/**
 * Where the eating-out money went: each restaurant's total and share for this month or the
 * last 3 / 12 months, most first. Tap a restaurant for its visits, and a visit for what was
 * on the receipt (fix its total or take it out there).
 */
export function EatingOutWhere({ meals, onChanged }: { meals: MealOut[]; onChanged: () => Promise<void> }) {
  const { t } = useT();
  const [period, setPeriod] = useState<PeriodChoice>('month');
  const [open, setOpen] = useState<string | null>(null);
  const day = isoDay(new Date());
  const today = new Date(`${day}T12:00:00`);
  const report = useMemo(() => {
    const at = new Date(`${day}T12:00:00`);
    return mealsByPlace(meals, period === 'month' ? [monthKey(at)] : lastMonths(at, period));
  }, [meals, period, day]);
  if (!meals.some(mealCounts)) return null;
  const max = Math.max(1, ...report.places.map((p) => p.spent));
  return (
    <Card>
      <H2>{t('food.spending.eatingOut.whereTitle')}</H2>
      <Segmented<PeriodChoice>
        label={t('food.spending.report.periodLabel')}
        options={[
          { label: monthName(monthKey(today), { month: 'short' }), value: 'month' },
          { label: t('food.spending.report.period3'), value: 3 },
          { label: t('food.spending.report.period12'), value: 12 },
        ]}
        value={period}
        onChange={(v) => {
          setPeriod(v);
          setOpen(null);
        }}
      />
      {report.places.length ? (
        <>
          <Muted>
            {period === 'month'
              ? t('food.spending.eatingOut.whereLeadMonth', { total: formatMoney(report.total), month: monthName(monthKey(today), { month: 'long', year: 'numeric' }) })
              : t('food.spending.eatingOut.whereLeadPeriod', { total: formatMoney(report.total), months: period })}
          </Muted>
          {report.places.map((p) => (
            <PlaceRow
              key={p.place}
              place={p}
              share={p.spent / max}
              open={open === p.place}
              onToggle={() => setOpen(open === p.place ? null : p.place)}
              onChanged={onChanged}
            />
          ))}
        </>
      ) : (
        <Muted>{t('food.spending.eatingOut.whereNone')}</Muted>
      )}
    </Card>
  );
}

/** A restaurant: what it came to and its share; tap for each visit. */
function PlaceRow({
  place,
  share,
  open,
  onToggle,
  onChanged,
}: {
  place: PlaceSpend;
  share: number;
  open: boolean;
  onToggle: () => void;
  onChanged: () => Promise<void>;
}) {
  const { t } = useT();
  const C = useColors();
  const amount = formatMoney(place.spent);
  const visits = t('food.spending.eatingOut.visits', { count: place.meals.length });
  return (
    <View style={{ gap: 4 }}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={t('food.spending.eatingOut.placeA11y', { place: place.place, amount, share: place.share, visits })}
        style={{ gap: 3 }}
      >
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
          <Text style={{ color: C.text, fontWeight: '600', flexShrink: 1 }}>
            {open ? '▾' : '▸'} {place.place}
          </Text>
          <Text style={{ color: C.text }}>{t('food.spending.report.categoryRow', { amount, share: place.share })}</Text>
        </Row>
        <ShareBar share={share} />
        <Muted>{visits}</Muted>
      </Pressable>
      {open && (
        <View style={{ paddingLeft: 16, gap: 4 }}>
          {place.meals.map((m) => (
            <VisitRow key={m.uid} meal={m} onChanged={onChanged} />
          ))}
        </View>
      )}
    </View>
  );
}

/** One visit: when, how, what it came to; tap for what was on the receipt, fix its total or take it out. */
function VisitRow({ meal, onChanged }: { meal: MealOut; onChanged: () => Promise<void> }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(meal.total.toFixed(2));
  const [busy, setBusy] = useState(false);
  const value = parseTypedPrice(text);
  const changed = value !== undefined && value > 0 && Math.abs(value - meal.total) >= 0.005;

  async function save() {
    if (!changed || value === undefined) return;
    setBusy(true);
    try {
      await setMealTotal(db, meal.uid, value);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteMealOut(db, meal.uid);
      await onChanged();
    } finally {
      setBusy(false);
    }
  }

  const details = [
    dayLabel(meal.eatenAt),
    t(`food.spending.eatingOut.categories.${meal.category}`),
    meal.how ? t(`food.spending.eatingOut.hows.${meal.how}`) : undefined,
    meal.people > 1 ? t('food.spending.eatingOut.people', { count: meal.people }) : undefined,
  ].filter(Boolean);
  const sums = [
    meal.subtotal ? t('food.scan.meal.subtotal', { amount: formatMoney(meal.subtotal) }) : undefined,
    meal.tax ? t('food.scan.meal.tax', { amount: formatMoney(meal.tax) }) : undefined,
    meal.tip ? t('food.scan.meal.tip', { amount: formatMoney(meal.tip) }) : undefined,
  ].filter(Boolean);
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 6 }}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={t('food.spending.eatingOut.visitA11y', { place: meal.place, day: dayLabel(meal.eatenAt), amount: formatMoney(meal.total) })}
      >
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', gap: 12 }}>
          <Text style={{ color: C.text, flexShrink: 1 }}>
            {open ? '▾' : '▸'} {details.join(' · ')}
          </Text>
          <Text style={{ color: C.text }}>{formatMoney(meal.total)}</Text>
        </Row>
      </Pressable>
      {open && (
        <View style={{ gap: 6, paddingLeft: 16 }}>
          {meal.dishes.length > 0 ? (
            meal.dishes.map((d, i) => (
              <Text key={`${d}-${i}`} style={{ color: C.text }}>
                {d}
              </Text>
            ))
          ) : (
            <Muted>{t('food.spending.eatingOut.noDishes')}</Muted>
          )}
          {sums.length > 0 && <Muted>{sums.join(' · ')}</Muted>}
          <Row style={{ gap: 8, alignItems: 'center' }}>
            <Input
              value={text}
              onChangeText={setText}
              onSubmitEditing={save}
              keyboardType="decimal-pad"
              inputMode="decimal"
              accessibilityLabel={t('food.spending.eatingOut.totalOf', { place: meal.place })}
              style={{ width: 96 }}
            />
            {changed && <Button label={t('food.spending.savePrice')} onPress={save} busy={busy} />}
            <Pressable
              onPress={remove}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={t('food.spending.eatingOut.removeOf', { place: meal.place })}
            >
              <Text style={{ color: C.danger }}>{t('food.spending.remove')}</Text>
            </Pressable>
          </Row>
        </View>
      )}
    </View>
  );
}

type When = 'today' | 'yesterday' | 'other';

/** Type in a meal out: where, what you paid (tax and tip in), when, and what kind of place. */
export function AddMealOut({ onAdded }: { onAdded: () => Promise<void> }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const [place, setPlace] = useState('');
  const [total, setTotal] = useState('');
  const [when, setWhen] = useState<When>('today');
  const [date, setDate] = useState('');
  const [category, setCategory] = useState<MealCategory>('restaurant');
  const [how, setHow] = useState<MealHow | undefined>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');
  const paid = parseTypedPrice(total);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const day = when === 'today' ? isoDay(today) : when === 'yesterday' ? isoDay(yesterday) : receiptDate(date.trim(), today);
  const badDate = when === 'other' && date.trim().length >= 8 && !day;
  const ready = place.trim().length > 0 && paid !== undefined && paid > 0 && !!day;

  async function add() {
    if (!ready || paid === undefined || !day) return;
    setBusy(true);
    try {
      await addMealOut(db, { place, total: paid, eatenAt: day, category, how, source: 'typed' });
      await onAdded();
      setSaved(t('food.spending.eatingOut.added', { place: place.trim(), amount: formatMoney(paid) }));
      setPlace('');
      setTotal('');
      setHow(undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <H2>{t('food.spending.eatingOut.addTitle')}</H2>
      <Muted>{t('food.spending.eatingOut.addLead')}</Muted>
      <Input
        value={place}
        onChangeText={setPlace}
        placeholder={t('food.spending.eatingOut.placePlaceholder')}
        accessibilityLabel={t('food.spending.eatingOut.placeLabel')}
      />
      <Input
        value={total}
        onChangeText={setTotal}
        placeholder={t('food.spending.eatingOut.totalPlaceholder')}
        accessibilityLabel={t('food.spending.eatingOut.totalLabel')}
        keyboardType="decimal-pad"
        inputMode="decimal"
      />
      <Muted>{t('food.spending.eatingOut.whenLabel')}</Muted>
      <Row>
        <Chip label={t('food.spending.eatingOut.today')} active={when === 'today'} onPress={() => setWhen('today')} />
        <Chip label={t('food.spending.eatingOut.yesterday')} active={when === 'yesterday'} onPress={() => setWhen('yesterday')} />
        <Chip label={t('food.spending.eatingOut.otherDay')} active={when === 'other'} onPress={() => setWhen('other')} />
      </Row>
      {when === 'other' && (
        <>
          <Input
            value={date}
            onChangeText={setDate}
            placeholder={t('food.spending.eatingOut.datePlaceholder')}
            accessibilityLabel={t('food.spending.eatingOut.dateLabel')}
          />
          {badDate && <Text style={{ color: C.danger }}>{t('food.spending.eatingOut.badDate', { example: isoDay(yesterday) })}</Text>}
        </>
      )}
      <Muted>{t('food.spending.eatingOut.kindLabel')}</Muted>
      <Row>
        {MEAL_CATEGORIES.map((c) => (
          <Chip key={c} label={t(`food.spending.eatingOut.categories.${c}`)} active={category === c} onPress={() => setCategory(c)} />
        ))}
      </Row>
      <Muted>{t('food.spending.eatingOut.howLabel')}</Muted>
      <Row>
        {MEAL_HOWS.map((h) => (
          <Chip key={h} label={t(`food.spending.eatingOut.hows.${h}`)} active={how === h} onPress={() => setHow(how === h ? undefined : h)} />
        ))}
      </Row>
      <Button label={t('food.spending.eatingOut.addButton')} onPress={add} disabled={!ready} busy={busy} />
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

function TableRow({ cells, header }: { cells: string[]; header?: boolean }) {
  const C = useColors();
  return (
    <View
      accessibilityRole={header ? 'header' : undefined}
      style={{ flexDirection: 'row', gap: 8, borderBottomWidth: header ? 1 : 0, borderBottomColor: C.border }}
    >
      {cells.map((c, i) => (
        <Text key={i} style={{ flex: i === 0 ? 2 : 1, textAlign: i === 0 ? 'left' : 'right', color: header ? C.muted : C.text, fontWeight: header ? '600' : '400' }}>
          {c}
        </Text>
      ))}
    </View>
  );
}
