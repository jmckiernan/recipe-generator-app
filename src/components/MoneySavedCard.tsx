// Tonight: what cooking at home has saved vs. takeout, this month and all time.
// Built from the "I made this" cook log; the maths is in domain/cost.

import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { DEFAULT_TAKEOUT, formatEstimate, moneySaved, savingsExplainer } from '../domain/cost';
import { useColors, Card, H2, Muted } from './ui';

export function MoneySavedCard() {
  const C = useColors();
  const db = useSQLiteContext();
  const { findRecipe, profile, today } = useAppData();
  const [cooks, setCooks] = useState<repo.CookEntry[]>([]);
  const [open, setOpen] = useState(false);
  const takeout = profile.takeoutPerServing ?? DEFAULT_TAKEOUT;

  useEffect(() => {
    let alive = true;
    repo
      .cookLog(db)
      .then((c) => alive && setCooks(c))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // Today's totals change whenever a meal is logged.
  }, [db, today]);

  const saved = useMemo(() => moneySaved({ cooks, findRecipe, takeoutPerServing: takeout }), [cooks, findRecipe, takeout]);
  if (saved.allTime.meals === 0) return null;

  const { month, allTime } = saved;
  return (
    <Card>
      <H2>💵 Saved {formatEstimate(month.saved)} this month vs. takeout</H2>
      <Muted>
        {month.meals} meal{month.meals === 1 ? '' : 's'} cooked this month · {formatEstimate(allTime.saved)} saved all time from{' '}
        {allTime.meals} meal{allTime.meals === 1 ? '' : 's'}
      </Muted>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={{ color: C.primary, fontWeight: '600' }}>{open ? 'Hide how this is worked out' : 'How this is worked out ›'}</Text>
      </Pressable>
      {open && <Muted>{savingsExplainer(takeout)} You can change the takeout price on Taste & settings.</Muted>}
    </Card>
  );
}
