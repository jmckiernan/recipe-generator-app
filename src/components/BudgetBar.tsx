// Budget mode: a calm "About $32 of $75 this week (est.)" bar for the week plan
// and shopping list. With receipts scanned this week it starts from what you really
// spent: "Spent $62 of $75 this week · about $18 more on the list". Shows nothing when
// budget mode is off.

import { View } from 'react-native';
import { useAppData } from '../state';
import { budgetMeter, budgetOf, shoppingSpend } from '../domain/budget';
import { spentThisWeek } from '../domain/prices';
import { useColors, Muted } from './ui';

export function BudgetBar({ names, note }: { names: string[]; note?: string }) {
  const C = useColors();
  const { profile, purchases } = useAppData();
  const b = budgetOf(profile);
  if (!b.on) return null;
  const m = budgetMeter(shoppingSpend(names), b.weekly, spentThisWeek(purchases));
  const color = m.over ? C.warn : C.primary;
  return (
    <View style={{ gap: 6 }} accessibilityLabel={m.label} testID="budget-bar">
      <Muted>
        💵 {m.label}
        {note ? ` · ${note}` : ''}
      </Muted>
      {m.budget !== undefined && (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: C.border, overflow: 'hidden', flexDirection: 'row' }}>
          {/* Spent (from receipts), then the estimate for what's still on the list, paler. */}
          <View style={{ width: `${Math.round(m.spentShare * 100)}%`, height: '100%', backgroundColor: color, opacity: 0.9 }} />
          <View style={{ width: `${Math.round((m.share - m.spentShare) * 100)}%`, height: '100%', backgroundColor: color, opacity: m.spent > 0 ? 0.45 : 0.7 }} />
        </View>
      )}
    </View>
  );
}
