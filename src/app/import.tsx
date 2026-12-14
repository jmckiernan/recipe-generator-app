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

export default function ImportScreen() {
  const C = useColors();
  const params = useLocalSearchParams<{ url?: string }>();
  const { items, planningProfile: profile } = useAppData();
  const imp = useRecipeImport(params.url ?? '');
  const [error, setError] = useState<string>();
  const [found, setFound] = useState<FoundRecipe[]>();
  const [blocked, setBlocked] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [editSites, setEditSites] = useState(false);

  // Search terms: what expires soonest first, then other non-staples.
  const terms = useMemo(() => {
    const exp = expiringItems(items, profile.expiryWarnDays + 2).map((i) => i.name);
    const rest = items.filter((i) => i.category !== 'leftovers' && !isStaple(i.name, profile.staples)).map((i) => i.name);
    return Array.from(new Set([...exp, ...rest])).slice(0, 8);
  }, [items, profile]);
  const [picked, setPicked] = useState<string[]>([]);
  const query = picked.length ? picked : terms.slice(0, 2);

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
    <Page title="Web recipes" subtitle="Import a recipe by link, or find recipes on your favorite sites." maxWidth={900}>
      <ImportByLink imp={imp} title="Import by link" />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>Find on your sites</H2>
          {!noSites && <Chip label={editSites ? 'Done' : 'Edit sites'} active={editSites} onPress={() => setEditSites(!editSites)} />}
        </Row>
        {(noSites || editSites) && (
          <>
            <Muted>{noSites ? 'Add your favorite recipe sites, then search them for recipes that use your food.' : 'Your sites:'}</Muted>
            <FavoriteSitesEditor />
          </>
        )}
        {!noSites && (
          <>
            <Muted>Using: {query.join(', ') || 'anything'}. Tap to change.</Muted>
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
            {aiConfigured() && (
              <Button label={searching ? 'Searching…' : 'Search my sites for me'} onPress={searchSites} disabled={searching} />
            )}
            {searching && <ActivityIndicator color={C.primary} />}
            {error && <Text style={{ color: C.danger }}>{error}</Text>}
            {blocked.length > 0 && (
              <Muted>
                Skipped {blocked.join(', ')}: {blocked.length === 1 ? "it doesn't" : "they don't"} allow AI search. Use the link below to search{' '}
                {blocked.length === 1 ? 'it' : 'them'} yourself.
              </Muted>
            )}
            {found?.length === 0 && <Muted>Nothing found. Try fewer ingredients.</Muted>}
            {found?.map((f) => (
              <View key={f.url} style={{ gap: 4, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.border }}>
                <Text style={{ fontSize: 16, fontWeight: '600', color: C.text }}>{f.title}</Text>
                <Muted>
                  {f.site} · {f.why}
                </Muted>
                <Row>
                  <Chip label="Import" onPress={() => imp.importUrl(f.url)} />
                  <Chip label="Open site" onPress={() => Linking.openURL(f.url)} />
                </Row>
              </View>
            ))}
            <Muted>Or search a site yourself:</Muted>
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
