// "Share with your household": pick what this person shares. Used on Taste &
// settings and on the Household screen (so you can choose before joining, too).

import { Switch, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { SHARE_OPTIONS, shareSettings, type ShareKey } from '../domain/sharing';
import { useColors, Card, H2, Muted } from './ui';

export function ShareChoices() {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh, household: hh } = useAppData();
  const share = shareSettings(profile.share);
  const inHousehold = !!hh.household;
  const missing = hh.sync.missing ?? [];

  async function toggle(key: ShareKey, on: boolean) {
    // Merge into the latest saved profile, so quick taps in a row don't overwrite each other.
    const current = await getProfile(db);
    await saveProfile(db, { ...current, share: { ...shareSettings(current.share), [key]: on } });
    await hh.sharingChanged(key, on);
    await refresh();
  }

  return (
    <Card>
      <H2>Share with your household</H2>
      <Muted>
        {inHousehold
          ? 'Turn on what you want to share. Shared things go both ways: yours go to the household, and you see what others share.'
          : 'Choose what to share once you join or start a household. You can change it any time.'}
      </Muted>
      {SHARE_OPTIONS.map((o) => {
        const on = share[o.key];
        const notOnServer = inHousehold && on && missing.includes(o.table);
        return (
          <View key={o.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, color: C.text, fontWeight: '600' }}>{o.label}</Text>
              <Text style={{ fontSize: 13, color: C.muted }}>
                {o.hint}
                {inHousehold && !on ? ' · only on this device' : ''}
              </Text>
              {notOnServer && (
                <Text style={{ fontSize: 13, color: C.warn }}>
                  Waiting for a household database update (see the README). It&apos;ll start sharing after that.
                </Text>
              )}
              {o.key === 'bookmarks' && on && !share.recipes && (
                <Text style={{ fontSize: 13, color: C.muted }}>
                  Bookmarked recipes you saved yourself (from websites or AI ideas) only show for others if saved recipes are shared too.
                </Text>
              )}
            </View>
            <Switch
              value={on}
              onValueChange={(v) => toggle(o.key, v)}
              accessibilityLabel={`Share ${o.label.toLowerCase()}`}
              trackColor={{ true: C.primary, false: C.border }}
              thumbColor={C.thumb}
              // react-native-web colors the "on" knob separately (its default is teal).
              {...({ activeThumbColor: C.thumb } as object)}
            />
          </View>
        );
      })}
      <Muted>Ratings, taste, and your week plan always stay personal.</Muted>
    </Card>
  );
}
