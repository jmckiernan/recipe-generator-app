// Your favorite recipe creators on YouTube and Instagram: add, remove.
// Used on Recipe videos and Taste & settings.
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { normalizeInstagramHandle, parseYoutubeChannelInput } from '../domain/social';
import type { Creator, VideoPlatform } from '../domain/types';
import { aiConfigured, findYoutubeChannels, type ChannelSummary } from '../ai/client';
import { getProfile, saveProfile } from '../db/repo';
import { useColors, Chip, Input, Muted, Row } from './ui';
import { Segmented } from './layout';
import { useT } from '../i18n/LanguageProvider';

export const PLATFORM_ICON: Record<VideoPlatform, string> = { youtube: '▶', instagram: '📷' };

export function creatorLabel(c: Creator): string {
  return `${PLATFORM_ICON[c.platform]} ${c.name}`;
}

export function CreatorsEditor() {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const { t } = useT();
  const [platform, setPlatform] = useState<VideoPlatform>('youtube');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [matches, setMatches] = useState<ChannelSummary[]>();

  async function setCreators(next: Creator[]) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, favoriteCreators: next });
    await refresh();
  }

  const has = (p: VideoPlatform, id: string) => profile.favoriteCreators.some((c) => c.platform === p && c.id === id);

  async function addInstagram() {
    const handle = normalizeInstagramHandle(draft);
    if (!handle) return setError(t('account.creators.badHandle'));
    setError(undefined);
    setDraft('');
    if (!has('instagram', handle)) await setCreators([...profile.favoriteCreators, { platform: 'instagram', id: handle, name: `@${handle}`, handle }]);
  }

  async function findYoutube() {
    const input = parseYoutubeChannelInput(draft);
    if (!input) return;
    if (!aiConfigured()) return setError(t('account.creators.needsServer'));
    setBusy(true);
    setError(undefined);
    setMatches(undefined);
    try {
      const found = await findYoutubeChannels(input);
      if (!found.length) setError(t('account.creators.noChannel'));
      setMatches(found);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function addChannel(c: ChannelSummary) {
    setMatches(undefined);
    setDraft('');
    if (!has('youtube', c.id)) {
      await setCreators([
        ...profile.favoriteCreators,
        { platform: 'youtube', id: c.id, name: c.title, handle: c.handle, thumbnail: c.thumbnail },
      ]);
    }
  }

  const submit = platform === 'youtube' ? findYoutube : addInstagram;
  return (
    <>
      {profile.favoriteCreators.length > 0 && (
        <Row>
          {profile.favoriteCreators.map((c) => (
            <Chip
              key={`${c.platform}:${c.id}`}
              label={`${creatorLabel(c)}  ✕`}
              onPress={() => setCreators(profile.favoriteCreators.filter((x) => !(x.platform === c.platform && x.id === c.id)))}
            />
          ))}
        </Row>
      )}
      <Segmented
        options={[
          // i18n-ignore
          { label: '▶ YouTube', value: 'youtube' as VideoPlatform },
          // i18n-ignore
          { label: '📷 Instagram', value: 'instagram' as VideoPlatform },
        ]}
        value={platform}
        onChange={(p) => {
          setPlatform(p);
          setError(undefined);
          setMatches(undefined);
        }}
      />
      <Row>
        <Input
          value={draft}
          onChangeText={setDraft}
          placeholder={platform === 'youtube' ? t('account.creators.youtubePlaceholder') : '@handle' /* i18n-ignore */}
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={submit}
          style={{ flex: 1, minWidth: 180 }}
        />
        <Chip label={platform === 'youtube' ? (busy ? t('account.creators.finding') : t('account.creators.find')) : t('common.add')} onPress={submit} />
      </Row>
      {busy && <ActivityIndicator color={C.primary} />}
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      {matches?.map((m) => (
        <Pressable
          key={m.id}
          onPress={() => addChannel(m)}
          accessibilityRole="button"
          accessibilityLabel={t('account.creators.addA11y', { name: m.title })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }}
        >
          {m.thumbnail ? (
            <Image source={{ uri: m.thumbnail }} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.border }} />
          ) : (
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.border }} />
          )}
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontWeight: '600' }}>{m.title}</Text>
            {m.handle ? <Muted>@{m.handle}</Muted> : null}
          </View>
          <Text style={{ color: C.primary, fontWeight: '600' }}>{has('youtube', m.id) ? t('common.added') : t('account.creators.plusAdd')}</Text>
        </Pressable>
      ))}
      {platform === 'instagram' && (
        <Muted>{t('account.creators.instagramNote')}</Muted>

      )}
    </>
  );
}
