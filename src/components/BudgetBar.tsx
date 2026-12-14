// Budget mode: a calm "About $32 of $75 this week (est.)" bar for the week plan
// and shopping list. Shows nothing when budget mode is off.

import { View } from 'react-native';
import { useAppData } from '../state';
import { budgetMeter, budgetOf, shoppingSpend } from '../domain/budget';
import { useColors, Muted } from './ui';

export function BudgetBar({ names, note }: { names: string[]; note?: string }) {
  const C = useColors();
  const { profile } = useAppData();
  const b = budgetOf(profile);
  if (!b.on) return null;
  const m = budgetMeter(shoppingSpend(names), b.weekly);
  return (
    <View style={{ gap: 6 }} accessibilityLabel={m.label} testID="budget-bar">
      <Muted>
        💵 {m.label}
        {note ? ` · ${note}` : ''}
      </Muted>
      {m.budget !== undefined && (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: C.border, overflow: 'hidden' }}>
          <View style={{ width: `${Math.round(m.share * 100)}%`, height: '100%', backgroundColor: m.over ? C.warn : C.primary, opacity: 0.7 }} />
        </View>
      )}
    </View>
  );
}
