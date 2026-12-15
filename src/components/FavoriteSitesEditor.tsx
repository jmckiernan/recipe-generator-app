// Your favorite recipe sites: add, remove, or pick from suggestions.
// Used on Taste & settings and right on the Web recipes page. Says which of your
// sites AI search can't use (src/domain/sites.ts), as soon as you add one.
import { useState } from 'react';
import { Text } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { aiBlocked, normalizeSite, SUGGESTED_SITES } from '../domain/sites';
import { getProfile, saveProfile } from '../db/repo';
import { useColors, Chip, Input, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function FavoriteSitesEditor() {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh, appSettings } = useAppData();
  const { t } = useT();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string>();

  async function setSites(sites: string[]) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, favoriteSites: sites });
    await refresh();
  }

  function add() {
    const vals = draft
      .split(',')
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean);
    const ok = vals.map(normalizeSite).filter((v): v is string => v !== null);
    setError(ok.length < vals.length ? t('account.sites.badAddress') : undefined);
    if (!ok.length) return;
    setDraft('');
    setSites(Array.from(new Set([...profile.favoriteSites, ...ok])));
  }

  const suggestions = SUGGESTED_SITES.filter((s) => !profile.favoriteSites.includes(s));
  // Brave Search (Admin → Features) can search every site.
  const noAi = appSettings.siteSearchEngine === 'ai' ? profile.favoriteSites.filter(aiBlocked) : [];
  return (
    <>
      {profile.favoriteSites.length > 0 && (
        <Row>
          {profile.favoriteSites.map((s) => (
            <Chip key={s} label={`${s}  ✕`} onPress={() => setSites(profile.favoriteSites.filter((x) => x !== s))} />
          ))}
        </Row>
      )}
      <Row>
        <Input
          value={draft}
          onChangeText={setDraft}
          placeholder="budgetbytes.com"
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={add}
          style={{ flex: 1 }}
        />
        <Chip label={t('common.add')} onPress={add} />

      </Row>
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      {noAi.length > 0 && <Muted>{t('account.sites.noAi', { count: noAi.length, sites: noAi.join(', ') })}</Muted>}
      {suggestions.length > 0 && (
        <Row>
          {suggestions.map((s) => (
            <Chip key={s} label={`+ ${s}`} onPress={() => setSites([...profile.favoriteSites, s])} />
          ))}
        </Row>
      )}
    </>
  );
}
