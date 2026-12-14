// Leftover remix: "Or turn it into…" ideas for each leftover on Tonight, and
// "Ideas for your leftovers" after saving leftovers on a recipe page.
// Logic lives in src/domain/remix.ts. Ideas open the recipe with ?leftover=<id>,
// so "I made this" uses up that leftover.

import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAppData } from '../state';
import { leftoverDish, remixIdeas, type RemixIdea } from '../domain/remix';
import { missingLabel } from '../domain/bookmarks';
import { normalizeName } from '../domain/normalize';
import type { InventoryItem, Recipe } from '../domain/types';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Card, H2, Muted, Row } from './ui';

const IDEAS_PER_LEFTOVER = 3;
const MAX_LEFTOVERS = 3;

/** Remix ideas for each leftover, honoring the allergies of whoever you're cooking for. */
function useRemixes(leftovers: InventoryItem[]): { item: InventoryItem; ideas: RemixIdea[] }[] {
  const { allRecipes, items, planningProfile, tasteRatings } = useAppData();
  return useMemo(
    () =>
      leftovers
        .map((item) => ({
          item,
          ideas: remixIdeas(item, allRecipes, items, planningProfile, tasteRatings, { limit: IDEAS_PER_LEFTOVER }),
        }))
        .filter((x) => x.ideas.length > 0),
    [leftovers, allRecipes, items, planningProfile, tasteRatings],
  );
}

function IdeaRow({ idea, leftover }: { idea: RemixIdea; leftover: InventoryItem }) {
  const C = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() =>
        router.push({ pathname: '/recipe/[id]', params: { id: idea.recipe.id, leftover: String(leftover.id) } })
      }
    >
      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
        <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>{idea.recipe.title}</Text>
        <Text style={{ fontSize: 13, color: idea.missing.length ? C.muted : C.primary }}>{missingLabel(idea.missing)}</Text>
      </Row>
    </Pressable>
  );
}

function RemixList({ remixes }: { remixes: { item: InventoryItem; ideas: RemixIdea[] }[] }) {
  const { t } = useT();
  return (
    <>
      {remixes.map(({ item, ideas }) => (
        <View key={item.id} style={{ gap: 6 }}>
          {remixes.length > 1 && <Muted>{t('tonight.remix.leftover', { dish: leftoverDish(item) })}</Muted>}
          {ideas.map((idea) => (
            <IdeaRow key={idea.recipe.id} idea={idea} leftover={item} />
          ))}
        </View>
      ))}
    </>
  );
}

/** Tonight: sits right after "Eat your leftovers first". */
export function LeftoverRemixCard() {
  const { t } = useT();
  const { items } = useAppData();
  const leftovers = useMemo(
    () =>
      items
        .filter((i) => i.category === 'leftovers')
        .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
        .slice(0, MAX_LEFTOVERS),
    [items],
  );
  const remixes = useRemixes(leftovers);
  if (remixes.length === 0) return null;
  return (
    <Card>
      <H2>{t('tonight.remix.title')}</H2>
      {remixes.length === 1 && <Muted>{t('tonight.remix.fromYourLeftover', { dish: leftoverDish(remixes[0].item) })}</Muted>}
      <RemixList remixes={remixes} />
    </Card>
  );
}

/** Recipe page, after saving leftovers: ideas for the leftovers you just saved. */
export function LeftoverIdeas({ dish }: { dish: Recipe }) {
  const { t } = useT();
  const { items } = useAppData();
  const key = normalizeName(dish.title.replace(/\s*\((lighter|hearty)\)$/, ''));
  const leftovers = useMemo(
    () =>
      items
        .filter((i) => i.category === 'leftovers' && normalizeName(leftoverDish(i)) === key)
        .sort((a, b) => b.id - a.id)
        .slice(0, 1),
    [items, key],
  );
  const remixes = useRemixes(leftovers);
  if (remixes.length === 0) return null;
  return (
    <Card>
      <H2>{t('tonight.remix.ideasTitle')}</H2>
      <Muted>{t('tonight.remix.ideasBody')}</Muted>
      <RemixList remixes={remixes} />
    </Card>
  );
}
