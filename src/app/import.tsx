// Recipes from the web (feature #3): import a recipe by link, or find recipes
// on your favorite sites that use what's in your fridge. Always links back to the source.

import { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useAppData } from '../state';
import { siteSearchUrl } from '../domain/sites';
import { expiringItems, isStaple } from '../domain/matcher';
import { aiConfigured, findOnSites, type FoundRecipe } from '../ai/client';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../components/ui';
import { Page } from '../components/layout';
import { FavoriteSitesEditor } from '../components/FavoriteSitesEditor';
import { ImportByLink, useRecipeImport } from '../components/ImportByLink';
import { PaidLock } from '../components/PaidLock';
import { useFeatureLocked } from '../sync/usePlan';
import { useT } from '../i18n/LanguageProvider';

export default function ImportScreen() {
  const { t } = useT();
  const C = useColors();
  const params = useLocalSearchParams<{ url?: string }>();
  const { items, planningProfile: profile } = useAppData();
  const imp = useRecipeImport(params.url ?? '');
  const [error, setError] = useState<string>();
  const [found, setFound] = useState<FoundRecipe[]>();
  const [blocked, setBlocked] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [editSites, setEditSites] = useState(false);
  const searchLocked = useFeatureLocked('site_search');

  // Search terms: what expires soonest first, then other non-staples.
  const terms = useMemo(() => {
    const exp = expiringItems(items, profile.expiryWarnDays + 2).map((i) => i.name);
    const rest = items.filter((i) => i.category !== 'leftovers' && !isStaple(i.name, profile.staples)).map((i) => i.name);
    return Array.from(new Set([...exp, ...rest])).slice(0, 8);
  }, [items, profile]);
  // Until you tap a chip, the two that expire soonest. After that, just what you picked:
  // unpicking the last one leaves none, rather than turning those two back on.
  // A pick whose food is gone has no chip to unpick, so it drops out.
  const [picked, setPicked] = useState<string[] | null>(null);
  const query = picked ? picked.filter((x) => terms.includes(x)) : terms.slice(0, 2);

  async function searchSites() {
    setSearching(true);
    setError(undefined);
    setBlocked([]);
    try {
      const r = await findOnSites({
        sites: profile.favoriteSites,
        ingredients: query,
        likes: profile.likes,
        allergies: profile.allergies,
      });
      setFound(r.recipes);
      setBlocked(r.blocked);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSearching(false);
    }
  }

  const noSites = profile.favoriteSites.length === 0;
  return (
    <Page title={t('library.importScreen.title')} subtitle={t('library.importScreen.subtitle')} maxWidth={900}>
      <ImportByLink imp={imp} title={t('library.importScreen.importByLink')} />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>{t('library.importScreen.findOnSites')}</H2>
          {!noSites && <Chip label={editSites ? t('common.done') : t('library.importScreen.editSites')} active={editSites} onPress={() => setEditSites(!editSites)} />}
        </Row>
        {(noSites || editSites) && (
          <>
            <Muted>{noSites ? t('library.importScreen.addSites') : t('library.importScreen.yourSites')}</Muted>
            <FavoriteSitesEditor />
          </>
        )}
        {!noSites && (
          <>
            <Muted>{t('library.importScreen.using', { terms: query.join(', ') || t('library.importScreen.anything') })}</Muted>
            <Row>
              {terms.map((t) => (
                <Chip
                  key={t}
                  label={t}
                  active={query.includes(t)}
                  onPress={() => setPicked(query.includes(t) ? query.filter((x) => x !== t) : [...query, t])}
                />
              ))}
            </Row>
            {aiConfigured() && searchLocked && <PaidLock feature="site_search" />}
            {aiConfigured() && !searchLocked && (
              <Button label={searching ? t('library.importScreen.searching') : t('library.importScreen.searchMySites')} onPress={searchSites} disabled={searching} />
            )}
            {searching && <ActivityIndicator color={C.primary} />}
            {error && <Text style={{ color: C.danger }}>{error}</Text>}
            {blocked.length > 0 && (
              <Muted>{t('library.importScreen.skipped', { count: blocked.length, sites: blocked.join(', ') })}</Muted>
            )}
            {found?.length === 0 && <Muted>{t('library.importScreen.nothingFound')}</Muted>}
            {found?.map((f) => (
              <View key={f.url} style={{ gap: 4, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.border }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: C.text }}>{f.title}</Text>
                <Muted>
                  {f.site} · {f.why}
                </Muted>
                <Row>
                  <Chip label={t('library.importScreen.import')} onPress={() => imp.importUrl(f.url)} />
                  <Chip label={t('library.importScreen.openSite')} onPress={() => Linking.openURL(f.url)} />
                </Row>
              </View>
            ))}
            <Muted>{t('library.importScreen.searchYourself')}</Muted>
            <Row>
              {profile.favoriteSites.map((s) => (
                <Pressable key={s} onPress={() => Linking.openURL(siteSearchUrl(s, query))}>
                  <Text style={{ color: C.primary, fontWeight: '600', paddingVertical: 4 }}>{s} ↗</Text>
                </Pressable>
              ))}
            </Row>
          </>
        )}
      </Card>
    </Page>
  );
}
