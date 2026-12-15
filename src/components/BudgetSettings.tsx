// Taste & settings → Budget mode: on or off, and an optional weekly grocery budget.
// Kept on this device only, in the profile (like the weekly plan reminder).

import { Text } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { budgetOf, WEEKLY_BUDGET_CHOICES, type BudgetSettings as Settings } from '../domain/budget';
import { useColors, Card, Chip, H2, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function BudgetSettings() {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const { t } = useT();
  const b = budgetOf(profile);

  async function persist(patch: Partial<Settings>) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, budget: { ...budgetOf(current), ...patch } });
    await refresh();
  }

  return (
    <Card>
      <H2>{t('account.budget.title')}</H2>
      <Muted>{t('account.budget.hint')}</Muted>
      <Row>
        <Chip label={t('common.off')} active={!b.on} onPress={() => persist({ on: false })} />
        <Chip label={t('common.on')} active={b.on} onPress={() => persist({ on: true })} />
      </Row>
      {b.on && (
        <>
          <Muted>{t('account.budget.weekly')}</Muted>
          <Row>
            <Chip label={t('common.none')} active={!b.weekly} onPress={() => persist({ weekly: undefined })} />
            {WEEKLY_BUDGET_CHOICES.map((d) => (
              <Chip key={d} label={`$${d}`} active={b.weekly === d} onPress={() => persist({ weekly: d })} />
            ))}
          </Row>
          <Text style={{ color: C.primary }}>
            {b.weekly
              ? t('account.budget.withBudget', { budget: `$${b.weekly}` })
              : t('account.budget.noBudget')}

          </Text>
        </>
      )}
    </Card>
  );
}
