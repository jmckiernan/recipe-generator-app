// "My kitchen gear": tick the special tools you have (domain/equipment). Saved on this
// device in the profile as soon as you tap. Before it's set, the common tools (sheet
// pan, baking dishes) start ticked and nothing is filtered; the first tap saves it.
// Used on Taste & settings and, folded away, in the first-run setup.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { COMMON_GEAR, EQUIPMENT } from '../domain/equipment';
import { toggleIn } from '../domain/firstRun';
import { useColors, Chip, H2, Muted, Row } from './ui';

export function GearPicker({ title = 'My kitchen gear' }: { title?: string }) {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const [busy, setBusy] = useState(false);
  const set = profile.gear !== undefined;
  const chosen = profile.gear ?? COMMON_GEAR;

  async function save(next: string[]) {
    if (busy) return;
    setBusy(true);
    try {
      const current = await getProfile(db);
      await saveProfile(db, { ...current, gear: next });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const on = (id: string) => chosen.includes(id);
  return (
    <View style={{ gap: 8 }}>
      <H2>{title}</H2>
      <Muted>
        Tick the special tools you have. Recipes that need something else get a small &quot;needs&quot; tag, and Tonight can show only what
        you can make. Pots, pans, knives, the oven and the stovetop are always counted.
      </Muted>
      <Row>
        {EQUIPMENT.map((e) => (
          <Chip key={e.id} label={on(e.id) ? `✓ ${e.label}` : e.label} active={on(e.id)} onPress={() => save(toggleIn(chosen, e.id))} />
        ))}
      </Row>
      <Text style={{ color: C.muted, fontSize: 13 }}>
        {set
          ? `${chosen.length} tool${chosen.length === 1 ? '' : 's'} marked. Saved on this device.`
          : 'Not set yet: the usual ones are ticked. Tap to change, or '}
        {!set && (
          <Text style={{ color: C.primary, fontWeight: '600' }} accessibilityRole="button" onPress={() => save(chosen)}>
            keep these
          </Text>
        )}
        {!set && '.'}
      </Text>
    </View>
  );
}
