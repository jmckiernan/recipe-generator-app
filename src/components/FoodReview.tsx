// Review foods before they're added (photo of food, voice add): untick, rename,
// change amounts, and pick fridge / freezer / pantry. Adding goes through the
// same repo.addItems as quick add, so each food gets a category and an estimated expiry.

import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { rowsToNewFoods, type ReviewRow } from '../domain/foodReview';
import type { Location } from '../domain/types';
import * as repo from '../db/repo';
import { ensurePermission } from '../notifications';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from './ui';
import { placeWord } from '../domain/inventory';
import { useT } from '../i18n/LanguageProvider';

const PLACES: Location[] = ['fridge', 'freezer', 'pantry'];

export function FoodReview({
  title,
  hint,
  rows: initial,
  onAdded,
  onCancel,
}: {
  title: string;
  hint?: string;
  rows: ReviewRow[];
  onAdded: (names: string[]) => void;
  onCancel?: () => void;
}) {
  const { t } = useT();
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (key: string, patch: Partial<ReviewRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const foods = rowsToNewFoods(rows);

  async function add() {
    if (!foods.length || busy) return;
    setBusy(true);
    try {
      await repo.addItems(db, foods);
      await refresh();
      ensurePermission().catch(() => {});
      onAdded(foods.map((f) => f.name));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <H2>{title}</H2>
      <Muted>{hint ?? t('food.review.hint')}</Muted>
      {rows.map((r) => (
        <ReviewRowFields key={r.key} row={r} onChange={(patch) => set(r.key, patch)} />
      ))}
      <Button label={busy ? t('food.adding') : t('food.addCount', { count: foods.length })} onPress={add} disabled={!foods.length || busy} />
      {onCancel && <Button label={t('food.review.startOver')} kind="secondary" onPress={onCancel} />}
      <Muted>{t('food.review.expiryNote')}</Muted>
    </Card>
  );
}

/** One food to check: keep it or not, its name, amount, count and place. `children` go under it. */
export function ReviewRowFields({ row: r, onChange, children }: { row: ReviewRow; onChange: (patch: Partial<ReviewRow>) => void; children?: ReactNode }) {
  const { t } = useT();
  const C = useColors();
  return (
    <View
      style={{ gap: 6, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.border, opacity: r.keep ? 1 : 0.55 }}
    >
      <Row style={{ flexWrap: 'nowrap' }}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={t('food.review.keep', { name: r.name })}
          aria-checked={r.keep}
          onPress={() => onChange({ keep: !r.keep })}
          hitSlop={8}
        >
          <Text style={{ fontSize: 22, color: r.keep ? C.primary : C.muted }}>{r.keep ? '☑' : '☐'}</Text>
        </Pressable>
        <Input
          value={r.name}
          onChangeText={(name) => onChange({ name })}
          accessibilityLabel={t('food.review.foodName')}
          style={{ flex: 2, minWidth: 0 }}
        />
        <Input
          value={r.amount}
          onChangeText={(amount) => onChange({ amount })}
          placeholder={t('food.review.amt')}
          accessibilityLabel={t('food.review.amountOf', { name: r.name })}
          style={{ flex: 1, minWidth: 0 }}
        />
        <Input
          value={String(r.count)}
          onChangeText={(v) => onChange({ count: parseInt(v.replace(/\D/g, ''), 10) || 1 })}
          keyboardType="number-pad"
          accessibilityLabel={t('food.review.howMany', { name: r.name })}
          style={{ width: 52 }}
        />
      </Row>
      <Row>
        {PLACES.map((l) => (
          <Chip key={l} label={placeWord(l)} active={r.location === l} onPress={() => onChange({ location: l })} />
        ))}
      </Row>
      {children}
    </View>
  );
}
