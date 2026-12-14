// Tonight: what cooking at home has saved vs. takeout, this month and all time.
// Built from the "I made this" cook log; the maths is in domain/cost.

import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { DEFAULT_TAKEOUT, formatEstimate, moneySaved, savingsExplainer } from '../domain/cost';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Card, H2, Muted } from './ui';

export function MoneySavedCard() {
  const { t } = useT();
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
      <H2>{t('tonight.money.title', { amount: formatEstimate(month.saved) })}</H2>
      <Muted>
        {t('tonight.money.cookedThisMonth', { count: month.meals })} ·{' '}
        {t('tonight.money.savedAllTime', { amount: formatEstimate(allTime.saved), count: allTime.meals })}
      </Muted>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={{ color: C.primary, fontWeight: '600' }}>{open ? t('tonight.money.hideHow') : t('tonight.money.showHow')}</Text>
      </Pressable>
      {open && <Muted>{savingsExplainer(takeout)} {t('tonight.money.changeTakeout')}</Muted>}
    </Card>
  );
}
