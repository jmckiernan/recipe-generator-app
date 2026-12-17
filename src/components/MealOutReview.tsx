// The Scan screen's check of a restaurant receipt (or email, text or delivery-app receipt)
// before it's saved as one meal out: the place, the day, what was paid with tax and tip,
// the kind of place, how, and for how many. Nothing goes on My food. "This is groceries"
// switches to the grocery list when the AI guessed wrong. Warns when the same meal looks
// saved already (a paper receipt and its email copy).

import { useMemo, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { addMealOut } from '../db/mealsOut';
import type { ReadReceipt, ReceiptItem } from '../ai/client';
import { formatMoney, HOME_CURRENCY, isoDay, parseTypedPrice, receiptDate } from '../domain/prices';
import { likelySaved, MEAL_CATEGORIES, MEAL_HOWS, type MealCategory, type MealHow, type MealSource } from '../domain/mealsOut';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from './ui';
import { PaidLock } from './PaidLock';
import { useFeatureLocked } from '../sync/usePlan';
import { localeTag } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

/** What the review starts from: the AI's reading, before any change. */
export function startingTotal(read: Pick<ReadReceipt, 'meal'>, items: Pick<ReceiptItem, 'price'>[]): number | undefined {
  if (read.meal?.total) return read.meal.total;
  // No total printed (or unreadable): the dishes plus tax and tip, when there's anything to add up.
  const dishes = items.reduce((s, i) => s + (i.price ?? 0), 0);
  if (!dishes) return undefined;
  return Math.round((dishes + (read.meal?.tax ?? 0) + (read.meal?.tip ?? 0)) * 100) / 100;
}

export function MealOutReview({
  read,
  items,
  source,
  onSaved,
  onGroceries,
}: {
  read: ReadReceipt;
  items: ReceiptItem[];
  source: MealSource;
  onSaved: (place: string, total: number) => void;
  onGroceries: () => void;
}) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { mealsOut, refresh } = useAppData();
  const locked = useFeatureLocked('eating_out');
  const today = new Date();
  const start = startingTotal(read, items);
  const [place, setPlace] = useState(read.place ?? read.store ?? '');
  const [totalText, setTotalText] = useState(start ? start.toFixed(2) : '');
  const [category, setCategory] = useState<MealCategory>(read.meal?.category ?? 'restaurant');
  const [how, setHow] = useState<MealHow | undefined>(read.meal?.how);
  const [peopleText, setPeopleText] = useState(String(read.meal?.people ?? 1));
  const [busy, setBusy] = useState(false);
  const day = receiptDate(read.date, today) ?? isoDay(today);
  const total = parseTypedPrice(totalText);
  const people = Math.max(1, Math.min(50, Math.round(Number(peopleText)) || 1));
  const otherCurrency = !!read.currency && read.currency !== HOME_CURRENCY;
  const ready = place.trim().length > 0 && total !== undefined && total > 0;
  const dup = useMemo(() => (total ? likelySaved(mealsOut, { place, eatenAt: day, total }) : undefined), [mealsOut, place, day, total]);
  // What was on the receipt, line by line, with what each cost: "smoked brisket bowl ×2 · $29.70".
  const dishes = items.map((i) => [i.count > 1 ? `${i.name} ×${i.count}` : i.name, i.price ? formatMoney(i.price) : ''].filter(Boolean).join(' · '));

  async function save() {
    if (!ready || total === undefined) return;
    setBusy(true);
    try {
      await addMealOut(
        db,
        {
          place,
          total,
          eatenAt: day,
          subtotal: read.meal?.subtotal,
          tax: read.meal?.tax,
          tip: read.meal?.tip,
          category,
          how,
          people,
          dishes,
          source,
          currency: read.currency,
        },
        today,
      );
      await refresh();
      onSaved(place.trim(), total);
    } finally {
      setBusy(false);
    }
  }

  const switchLink = (
    <Pressable onPress={onGroceries} accessibilityRole="button">
      <Text style={{ color: C.primary, fontWeight: '600' }}>{t('food.scan.meal.isGroceries')}</Text>
    </Pressable>
  );

  if (locked) {
    return (
      <Card>
        <H2>{t('food.scan.meal.title', { place: place || t('food.scan.meal.aRestaurant') })}</H2>
        <PaidLock feature="eating_out" />
        {switchLink}
      </Card>
    );
  }

  const details = [
    read.meal?.subtotal ? t('food.scan.meal.subtotal', { amount: formatMoney(read.meal.subtotal) }) : undefined,
    read.meal?.tax ? t('food.scan.meal.tax', { amount: formatMoney(read.meal.tax) }) : undefined,
    read.meal?.tip ? t('food.scan.meal.tip', { amount: formatMoney(read.meal.tip) }) : undefined,
  ].filter(Boolean);

  return (
    <Card>
      <H2>{t('food.scan.meal.title', { place: place.trim() || t('food.scan.meal.aRestaurant') })}</H2>
      <Muted>{t('food.scan.meal.lead', { day: dayLabel(day) })}</Muted>
      {dishes.length > 0 && <Muted>{dishes.join(' · ')}</Muted>}
      <Input value={place} onChangeText={setPlace} accessibilityLabel={t('food.spending.eatingOut.placeLabel')} placeholder={t('food.spending.eatingOut.placePlaceholder')} />
      <Row style={{ gap: 8, alignItems: 'center', flexWrap: 'nowrap' }}>
        <Input
          value={totalText}
          onChangeText={setTotalText}
          keyboardType="decimal-pad"
          inputMode="decimal"
          accessibilityLabel={t('food.spending.eatingOut.totalLabel')}
          placeholder={t('food.spending.eatingOut.totalPlaceholder')}
          style={{ flex: 1, minWidth: 0 }}
        />
        <Input
          value={peopleText}
          onChangeText={setPeopleText}
          keyboardType="number-pad"
          inputMode="numeric"
          accessibilityLabel={t('food.scan.meal.peopleLabel')}
          style={{ width: 64, textAlign: 'right' }}
        />
        <Muted>{t('food.scan.meal.peopleUnit', { count: people })}</Muted>
      </Row>
      {details.length > 0 && <Muted>{details.join(' · ')}</Muted>}
      {!read.meal?.total && <Muted>{t('food.scan.meal.noTotal')}</Muted>}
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
      {dup && <Text style={{ color: C.warn }}>{t('food.scan.meal.duplicate', { place: dup.place, day: dayLabel(dup.eatenAt), amount: formatMoney(dup.total) })}</Text>}
      {otherCurrency && <Muted>{t('food.scan.meal.otherCurrency', { currency: read.currency! })}</Muted>}
      <Muted>{t('food.scan.meal.notFood')}</Muted>
      <Button label={t('food.scan.meal.save')} onPress={save} disabled={!ready} busy={busy} />
      {switchLink}
    </Card>
  );
}

/** "Dec 16" for a YYYY-MM-DD day. */
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString(localeTag(), { month: 'short', day: 'numeric' });
}
