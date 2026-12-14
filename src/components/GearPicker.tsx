// "My kitchen gear": tick the special tools you have (domain/equipment). Saved on this
// device in the profile as soon as you tap. Before it's set, the common tools (sheet
// pan, baking dishes) start ticked and nothing is filtered; the first tap saves it.
// Used on Taste & settings and, folded away, in the first-run setup.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { COMMON_GEAR, EQUIPMENT, gearLabel } from '../domain/equipment';
import { toggleIn } from '../domain/firstRun';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Chip, H2, Muted, Row } from './ui';

export function GearPicker({ title }: { title?: string }) {
  const { t } = useT();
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
      <H2>{title ?? t('tonight.gear.pickerTitle')}</H2>
      <Muted>{t('tonight.gear.pickerIntro')}</Muted>
      <Row>
        {EQUIPMENT.map((e) => (
          <Chip key={e.id} label={on(e.id) ? `✓ ${gearLabel(e.id)}` : gearLabel(e.id)} active={on(e.id)} onPress={() => save(toggleIn(chosen, e.id))} />
        ))}
      </Row>
      <Text style={{ color: C.muted, fontSize: 13 }}>
        {set
          ? t('tonight.gear.marked', { count: chosen.length })
          : t('tonight.gear.notSet')}
        {!set && (
          <Text style={{ color: C.primary, fontWeight: '600' }} accessibilityRole="button" onPress={() => save(chosen)}>
            {t('tonight.gear.keepThese')}
          </Text>
        )}
        {!set && '.'}
      </Text>
    </View>
  );
}
