// Taste & settings → Budget mode: on or off, and an optional weekly grocery budget.
// Kept on this device only, in the profile (like the weekly plan reminder).

import { Text } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { budgetOf, WEEKLY_BUDGET_CHOICES, type BudgetSettings as Settings } from '../domain/budget';
import { useColors, Card, Chip, H2, Muted, Row } from './ui';

export function BudgetSettings() {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const b = budgetOf(profile);

  async function persist(patch: Partial<Settings>) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, budget: { ...budgetOf(current), ...patch } });
    await refresh();
  }

  return (
    <Card>
      <H2>Budget mode</H2>
      <Muted>
        Puts cheaper dinners first and shows rough costs. Food you already have counts as free, so using up your fridge ranks higher.
        Prices are estimates from typical US grocery prices.
      </Muted>
      <Row>
        <Chip label="Off" active={!b.on} onPress={() => persist({ on: false })} />
        <Chip label="On" active={b.on} onPress={() => persist({ on: true })} />
      </Row>
      {b.on && (
        <>
          <Muted>Weekly grocery budget (optional):</Muted>
          <Row>
            <Chip label="None" active={!b.weekly} onPress={() => persist({ weekly: undefined })} />
            {WEEKLY_BUDGET_CHOICES.map((d) => (
              <Chip key={d} label={`$${d}`} active={b.weekly === d} onPress={() => persist({ weekly: d })} />
            ))}
          </Row>
          <Text style={{ color: C.primary }}>
            {b.weekly
              ? `The week plan and shopping list show about how much of $${b.weekly} the things to buy might cost.`
              : 'Recipe cards show about how much a serving costs. Add a budget to see it on the week plan and shopping list.'}
          </Text>
        </>
      )}
    </Card>
  );
}
