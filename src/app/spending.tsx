// Spending: what your receipts add up to this month and how much of it was tossed, what
// the meals you cooked cost, and the prices you've paid by food, where a misread price can
// be fixed or one typed in. Opened from the sidebar (wide screens), the Food report, and the
// Scan screen after a receipt or order is added. A paid extra (domain/features).

import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { addTypedPrice, deletePurchase, setPaid } from '../db/prices';
import { formatEstimate, pricesNote } from '../domain/cost';
import { counts, formatMoney, parseTypedPrice, type Purchase } from '../domain/prices';
import { mealsCooked, perPound, pricesByFood, spendingSummary, type FoodPrices } from '../domain/spending';
import { Button, Card, H2, Input, Muted, Row, useColors } from '../components/ui';
import { Columns, Page } from '../components/layout';
import { PaidLock } from '../components/PaidLock';
import { useFeatureLocked } from '../sync/usePlan';
import { localeTag } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

/** Foods listed under Your prices before "Show all". */
const FOOD_ROWS = 25;

export default function SpendingScreen() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { purchases, findRecipe, items, refresh } = useAppData();
  const locked = useFeatureLocked('spending');
  const [log, setLog] = useState<repo.LogEntry[] | null>(null);
  const [cooks, setCooks] = useState<repo.CookEntry[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);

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

  if (locked) {
    return (
      <Page title={t('food.spending.title')} subtitle={t('food.spending.subtitle')} maxWidth={1100}>
        <Card>
          <PaidLock feature="spending" hint={t('food.spending.lockedHint')} />
        </Card>
      </Page>
    );
  }
  if (!log) return <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />;

  const summary = spendingSummary(purchases, log);
  const meals = mealsCooked(cooks, findRecipe);
  const foods = pricesByFood(purchases);
  const shown = all ? foods : foods.slice(0, FOOD_ROWS);
  const elsewhere = purchases.filter((p) => !counts(p)).length;
  const { month, lastMonth } = summary;

  const start = foods.length === 0 && (
    <Card>
      <H2>{t('food.spending.emptyTitle')}</H2>
      <Muted>{t('food.spending.emptyBody')}</Muted>
      <Button label={t('food.spending.scanReceipt')} onPress={() => router.push({ pathname: '/scan', params: { mode: 'receipt' } })} />
      <Button label={t('food.spending.readOrder')} kind="secondary" onPress={() => router.push({ pathname: '/scan', params: { mode: 'order' } })} />
    </Card>
  );

  const monthCard = foods.length > 0 && (
    <Card>
      <H2>{t('food.spending.monthTitle')}</H2>
      {month.spent > 0 ? (
        <>
          <Row style={{ gap: 24 }}>
            <Stat value={formatMoney(month.spent)} label={t('food.spending.spent')} color={C.text} />
            <Stat value={formatEstimate(summary.wastedMonth)} label={t('food.spending.tossed')} color={summary.wastedMonth > 0 ? C.danger : C.text} />
            {summary.wasteShare !== undefined && <Stat value={`${summary.wasteShare}%`} label={t('food.spending.tossedShare')} color={C.text} />}
          </Row>
          <Muted>
            {t('food.spending.lines', { count: month.lines })} · {t('food.spending.trips', { count: month.trips })}
          </Muted>
        </>
      ) : (
        <Muted>{t('food.spending.nothingThisMonth')}</Muted>
      )}
      {lastMonth.spent > 0 && <Muted>{t('food.spending.lastMonth', { amount: formatMoney(lastMonth.spent) })}</Muted>}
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

  const pricesCard = foods.length > 0 && (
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

  const about = (
    <Card>
      <H2>{t('food.spending.aboutTitle')}</H2>
      <Muted>{pricesNote()}</Muted>
      <Muted>{t('food.spending.beforeTax')}</Muted>
      {elsewhere > 0 && <Muted>{t('food.spending.otherCurrency', { count: elsewhere })}</Muted>}
    </Card>
  );

  return (
    <Page title={t('food.spending.title')} subtitle={t('food.spending.subtitle')} maxWidth={1100}>
      <Columns
        main={
          <>
            {start}
            {monthCard}
            {mealsCard}
            {pricesCard}
          </>
        }
        side={
          <>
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

/** How your price for this food compares with typical, or nothing when there's no recent one. */
function compared(f: FoodPrices, t: T): string | undefined {
  if (!f.yours) return undefined;
  const pct = Math.round((f.yours.factor - 1) * 100);
  if (Math.abs(pct) < 5) return t('food.spending.aboutTypical');
  return pct < 0 ? t('food.spending.belowTypical', { pct: String(-pct) }) : t('food.spending.aboveTypical', { pct: String(pct) });
}

/** "Dec 3" for a YYYY-MM-DD day, in local time. */
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(localeTag(), { month: 'short', day: 'numeric' });
}
