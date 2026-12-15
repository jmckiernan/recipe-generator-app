// Taste & settings → Weekly plan reminder: on or off, the day, and the time.
// Kept on this device only (each person sets their own).

import { Platform, Text } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { ensurePermission } from '../notifications';
import {
  DEFAULT_PLAN_REMINDER,
  planReminderOf,
  timeLabel,
  weekdayName,
  weekdayShort,
  type PlanReminderSettings as Settings,
} from '../domain/planReminder';
import { useColors, Card, Chip, H2, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

const HOURS = [9, 12, 17, 19];
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
/** "lun" → "Lun" for a chip on its own (Spanish weekdays are lower case). */
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function PlanReminderSettings() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const r = planReminderOf(profile);
  const web = Platform.OS === 'web';

  async function persist(patch: Partial<Settings>) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, planReminder: { ...planReminderOf(current), ...patch } });
    await refresh();
  }

  async function turnOn() {
    // Suggest Sunday 5 pm the first time; keep an earlier choice after that.
    const first = !profile.planReminder;
    await persist(first ? { ...DEFAULT_PLAN_REMINDER, on: true } : { on: true });
    if (!web) await ensurePermission().catch(() => false);
  }

  return (
    <Card>
      <H2>{t('plan.reminder.settingsTitle')}</H2>
      <Muted>{web ? t('plan.reminder.settingsWeb') : t('plan.reminder.settingsPhone')}</Muted>
      <Row>
        <Chip label={t('common.off')} active={!r.on} onPress={() => persist({ on: false })} />
        <Chip label={t('common.on')} active={r.on} onPress={turnOn} />
      </Row>
      {r.on && (
        <>
          <Muted>{t('plan.reminder.day')}</Muted>
          <Row>
            {WEEKDAYS.map((i) => (
              <Chip key={i} label={capitalize(weekdayShort(i))} active={r.weekday === i} onPress={() => persist({ weekday: i, dismissedOn: undefined })} />
            ))}
          </Row>
          <Muted>{t('plan.reminder.time')}</Muted>
          <Row>
            {HOURS.map((h) => (
              <Chip key={h} label={timeLabel(h)} active={r.hour === h && r.minute === 0} onPress={() => persist({ hour: h, minute: 0 })} />
            ))}
          </Row>
          <Text style={{ color: C.primary }}>
            {web
              ? t('plan.reminder.statusWeb', { time: timeLabel(r.hour, r.minute), day: weekdayName(r.weekday) })
              : t('plan.reminder.statusPhone', { day: weekdayName(r.weekday), time: timeLabel(r.hour, r.minute) })}
          </Text>
        </>
      )}
    </Card>
  );
}
