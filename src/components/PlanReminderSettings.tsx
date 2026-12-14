// Taste & settings → Weekly plan reminder: on or off, the day, and the time.
// Kept on this device only (each person sets their own).

import { Platform, Text } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { ensurePermission } from '../notifications';
import {
  DEFAULT_PLAN_REMINDER,
  planReminderOf,
  timeLabel,
  WEEKDAY_NAMES,
  type PlanReminderSettings as Settings,
} from '../domain/planReminder';
import { useColors, Card, Chip, H2, Muted, Row } from './ui';

const HOURS = [9, 12, 17, 19];

export function PlanReminderSettings() {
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
      <H2>Weekly plan reminder</H2>
      <Muted>
        {web
          ? 'From the day and time you choose, Tonight shows a “Plan next week” card: dinners you can make from what you have, and what to buy.'
          : 'A weekly nudge to plan: dinners you can make from what you have, and what to buy. Tap it to open the week plan.'}
      </Muted>
      <Row>
        <Chip label="Off" active={!r.on} onPress={() => persist({ on: false })} />
        <Chip label="On" active={r.on} onPress={turnOn} />
      </Row>
      {r.on && (
        <>
          <Muted>Day:</Muted>
          <Row>
            {WEEKDAY_NAMES.map((name, i) => (
              <Chip key={name} label={name.slice(0, 3)} active={r.weekday === i} onPress={() => persist({ weekday: i, dismissedOn: undefined })} />
            ))}
          </Row>
          <Muted>Time:</Muted>
          <Row>
            {HOURS.map((h) => (
              <Chip key={h} label={timeLabel(h)} active={r.hour === h && r.minute === 0} onPress={() => persist({ hour: h, minute: 0 })} />
            ))}
          </Row>
          <Text style={{ color: C.primary }}>
            {web
              ? `Shows on Tonight from ${timeLabel(r.hour, r.minute)} every ${WEEKDAY_NAMES[r.weekday]}.`
              : `Every ${WEEKDAY_NAMES[r.weekday]} at ${timeLabel(r.hour, r.minute)}.`}
          </Text>
        </>
      )}
    </Card>
  );
}
