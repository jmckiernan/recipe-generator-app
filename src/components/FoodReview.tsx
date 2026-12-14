// Review foods before they're added (photo of food, voice add): untick, rename,
// change amounts, and pick fridge / freezer / pantry. Adding goes through the
// same repo.addItem as quick add, so each food gets a category and an estimated expiry.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { rowsToNewFoods, type ReviewRow } from '../domain/foodReview';
import type { Location } from '../domain/types';
import * as repo from '../db/repo';
import { ensurePermission } from '../notifications';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from './ui';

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
  const C = useColors();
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
      for (const f of foods) await repo.addItem(db, f);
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
      <Muted>{hint ?? 'Untick anything you don’t want, fix names and amounts, and choose where each one goes.'}</Muted>
      {rows.map((r) => (
        <View
          key={r.key}
          style={{ gap: 6, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.border, opacity: r.keep ? 1 : 0.55 }}
        >
          <Row style={{ flexWrap: 'nowrap' }}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={`Keep ${r.name}`}
              accessibilityState={{ checked: r.keep }}
              onPress={() => set(r.key, { keep: !r.keep })}
              hitSlop={8}
            >
              <Text style={{ fontSize: 22, color: r.keep ? C.primary : C.muted }}>{r.keep ? '☑' : '☐'}</Text>
            </Pressable>
            <Input
              value={r.name}
              onChangeText={(name) => set(r.key, { name })}
              accessibilityLabel="Food name"
              style={{ flex: 2, minWidth: 0 }}
            />
            <Input
              value={r.amount}
              onChangeText={(amount) => set(r.key, { amount })}
              placeholder="amt"
              accessibilityLabel={`Amount of ${r.name}`}
              style={{ flex: 1, minWidth: 0 }}
            />
            <Input
              value={String(r.count)}
              onChangeText={(t) => set(r.key, { count: parseInt(t.replace(/\D/g, ''), 10) || 1 })}
              keyboardType="number-pad"
              accessibilityLabel={`How many ${r.name}`}
              style={{ width: 52 }}
            />
          </Row>
          <Row>
            {PLACES.map((l) => (
              <Chip key={l} label={l} active={r.location === l} onPress={() => set(r.key, { location: l })} />
            ))}
          </Row>
        </View>
      ))}
      <Button label={busy ? 'Adding…' : `Add ${foods.length} to My Food`} onPress={add} disabled={!foods.length || busy} />
      {onCancel && <Button label="Start over" kind="secondary" onPress={onCancel} />}
      <Muted>Expiry dates are estimated (~) from the type of food and where it&apos;s kept. Fix them on My Food.</Muted>
    </Card>
  );
}
