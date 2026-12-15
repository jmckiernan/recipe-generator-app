// "Share with your household": pick what this person shares. Used on Taste &
// settings and on the Household screen (so you can choose before joining, too).

import { Switch, Text, View } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { SHARE_OPTIONS, shareSettings, type ShareKey } from '../domain/sharing';
import { useColors, Card, H2, Muted } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function ShareChoices() {
  const C = useColors();
  const db = useSQLiteContext();
  const { t } = useT();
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
      <H2>{t('account.share.title')}</H2>
      <Muted>
        {inHousehold
          ? t('account.share.introMember')
          : t('account.share.introNotYet')}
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
                {inHousehold && !on ? ` · ${t('account.share.onlyHere')}` : ''}
              </Text>
              {notOnServer && (
                <Text style={{ fontSize: 13, color: C.warn }}>
                  {t('account.share.waitingServer')}
                </Text>
              )}
              {o.key === 'bookmarks' && on && !share.recipes && (
                <Text style={{ fontSize: 13, color: C.muted }}>
                  {t('account.share.bookmarksNeedRecipes')}
                </Text>
              )}
            </View>
            <Switch
              value={on}
              onValueChange={(v) => toggle(o.key, v)}
              accessibilityLabel={t('account.share.toggleA11y', { what: o.inline })}
              trackColor={{ true: C.primary, false: C.border }}
              thumbColor={C.thumb}
              // react-native-web colors the "on" knob separately (its default is teal).
              {...({ activeThumbColor: C.thumb } as object)}
            />
          </View>
        );
      })}
      <Muted>{t('account.share.alwaysPersonal')}</Muted>

    </Card>
  );
}
