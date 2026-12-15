// "My kitchen gear": tick the special tools you have (domain/equipment). Saved on this
// device in the profile as soon as you tap. Before it's set, the common tools (sheet
// pan, baking dishes) start ticked and nothing is filtered; the first tap saves it.
// Used on Taste & settings and, folded away, in the first-run setup.
// "Want this" switches the chips to the gear wishlist: tap a tool you don't have to
// save it for later (List tab → Kitchen gear).

import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { COMMON_GEAR, EQUIPMENT, gearLabel } from '../domain/equipment';
import { toggleIn } from '../domain/firstRun';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Chip, H2, Muted, Row } from './ui';
import { Segmented } from './layout';
import { useGearWishlist } from './useGearWishlist';

export function GearPicker({ title }: { title?: string }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh, drinksSetting } = useAppData();
  const [busy, setBusy] = useState(false);
  // Bar tools only once Drinks is on.
  const gear = EQUIPMENT.filter((e) => !e.bar || drinksSetting !== 'off');
  const [mode, setMode] = useState<'have' | 'want'>('have');
  const wish = useGearWishlist();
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
      <Segmented
        options={[
          { label: t('tonight.gear.modeHave'), value: 'have' as const },
          { label: t('tonight.gear.modeWant'), value: 'want' as const },
        ]}
        value={mode}
        onChange={setMode}
      />
      {mode === 'have' ? (
        <Row>
          {gear.map((e) => (
            <Chip key={e.id} label={on(e.id) ? `✓ ${gearLabel(e.id)}` : gearLabel(e.id)} active={on(e.id)} onPress={() => save(toggleIn(chosen, e.id))} />
          ))}
        </Row>
      ) : (
        <>
          <Muted>{t('tonight.gear.wantIntro')}</Muted>
          <Row>
            {gear.filter((e) => !on(e.id)).map((e) => (
              <Chip
                key={e.id}
                label={wish.wished(e.id) ? `★ ${gearLabel(e.id)}` : `☆ ${gearLabel(e.id)}`}
                active={wish.wished(e.id)}
                onPress={() => wish.toggle(e.id)}
              />
            ))}
          </Row>
          <Muted>{t('tonight.gear.wantCount', { count: wish.wishlist.length })}</Muted>
        </>
      )}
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
