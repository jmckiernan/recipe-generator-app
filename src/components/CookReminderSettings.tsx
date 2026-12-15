// Taste & settings → "Your turn to cook" reminder: on or off, what time the day
// before, and (phones) whether to also remind you about nights cooked by people
// without an account. Kept on this device only (each person sets their own), next
// to the weekly plan reminder.

import { Platform, Text } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { ensurePermission } from '../notifications';
import { cookReminderOf, type CookReminderSettings as Settings } from '../domain/mealCooks';
import { timeLabel } from '../domain/planReminder';
import { useColors, Card, Chip, H2, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

const HOURS = [9, 12, 17, 18, 20];

export function CookReminderSettings() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const r = cookReminderOf(profile);
  const web = Platform.OS === 'web';

  async function persist(patch: Partial<Settings>) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, cookReminder: { ...cookReminderOf(current), ...patch } });
    await refresh();
    if (patch.on && !web) await ensurePermission().catch(() => false);
  }

  return (
    <Card>
      <H2>{t('plan.cookReminder.title')}</H2>
      <Muted>{web ? t('plan.cookReminder.settingsWeb') : t('plan.cookReminder.settingsPhone')}</Muted>
      <Row>
        <Chip label={t('common.off')} active={!r.on} onPress={() => persist({ on: false })} />
        <Chip label={t('common.on')} active={r.on} onPress={() => persist({ on: true })} />
      </Row>
      {r.on && (
        <>
          <Muted>{t('plan.cookReminder.timeLabel')}</Muted>
          <Row>
            {HOURS.map((h) => (
              <Chip key={h} label={timeLabel(h)} active={r.hour === h && r.minute === 0} onPress={() => persist({ hour: h, minute: 0 })} />
            ))}
          </Row>
          <Text style={{ color: C.primary }}>
            {web
              ? t('plan.cookReminder.statusWeb', { time: timeLabel(r.hour, r.minute) })
              : t('plan.cookReminder.statusPhone', { time: timeLabel(r.hour, r.minute) })}
          </Text>
          {!web && (
            <>
              <Muted>{t('plan.cookReminder.peopleLabel')}</Muted>
              <Row>
                <Chip label={t('common.off')} active={!r.people} onPress={() => persist({ people: false })} />
                <Chip label={t('common.on')} active={r.people} onPress={() => persist({ people: true })} />
              </Row>
            </>
          )}
        </>
      )}
    </Card>
  );
}
