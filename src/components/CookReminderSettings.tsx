// Taste & settings → "Your turn to cook" reminder: on or off, and what time the
// day before. Kept on this device only (each person sets their own), next to the
// weekly plan reminder.

import { Platform, Text } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { ensurePermission } from '../notifications';
import { cookReminderOf, type CookReminderSettings as Settings } from '../domain/mealCooks';
import { timeLabel } from '../domain/planReminder';
import { useColors, Card, Chip, H2, Muted, Row } from './ui';

const HOURS = [9, 12, 17, 18, 20];

export function CookReminderSettings() {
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
      <H2>Your turn to cook</H2>
      <Muted>
        {web
          ? 'When a dinner on the week plan is yours to cook, Tonight says so. Phones also get a reminder the day before.'
          : 'The day before a dinner you’re cooking (Week plan → Cook), a reminder with what’s still missing.'}
      </Muted>
      <Row>
        <Chip label="Off" active={!r.on} onPress={() => persist({ on: false })} />
        <Chip label="On" active={r.on} onPress={() => persist({ on: true })} />
      </Row>
      {r.on && (
        <>
          <Muted>Time, the day before:</Muted>
          <Row>
            {HOURS.map((h) => (
              <Chip key={h} label={timeLabel(h)} active={r.hour === h && r.minute === 0} onPress={() => persist({ hour: h, minute: 0 })} />
            ))}
          </Row>
          <Text style={{ color: C.primary }}>
            {web ? `Phones remind you at ${timeLabel(r.hour, r.minute)} the day before.` : `At ${timeLabel(r.hour, r.minute)} the day before.`}
          </Text>
        </>
      )}
    </Card>
  );
}
