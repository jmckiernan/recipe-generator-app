// Tonight, on the web: the weekly "Plan next week" reminder as a card, since the web
// has no notifications. Shows from the chosen time to the end of the day (Taste & settings → Weekly plan
// reminder) until dismissed. Phones get a notification instead (src/notifications.ts).

import { Platform, Pressable, Text } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { planReminderOf, showPlanCard, summaryLine } from '../domain/planReminder';
import { toISODate } from '../domain/shelfLife';
import { usePlanSummary } from './usePlanReminder';
import { Button, useColors, Card, H2, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function PlanReminderCard() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const reminder = planReminderOf(profile);
  const show = Platform.OS === 'web' && showPlanCard(reminder, new Date());
  const summary = usePlanSummary(show);
  if (!show || !summary) return null;

  async function dismiss() {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, planReminder: { ...planReminderOf(current), dismissedOn: toISODate(new Date()) } });
    await refresh();
  }

  const line = summaryLine(summary);
  return (
    <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primary }}>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <H2>{t('plan.reminder.cardTitle')}</H2>
        <Pressable onPress={dismiss} accessibilityRole="button" accessibilityLabel={t('plan.reminder.dismiss')} hitSlop={10}>
          <Text style={{ color: C.muted, fontSize: 18 }}>✕</Text>
        </Pressable>
      </Row>
      <Text style={{ color: C.text, fontSize: 15 }}>{line.charAt(0).toUpperCase() + line.slice(1)}.</Text>
      <Button label={t('plan.reminder.openPlan')} onPress={() => router.push('/plan')} />
    </Card>
  );
}
