// "My recipes": what you want to cook (bookmarks), what you like (feeds your taste
// profile), favorites (4–5 stars), recipes saved from the web, AI, or added
// yourself, and everything you've rated.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { setMark } from '../db/repo';
import { cookLaterList, missingLabel, type CookLaterEntry } from '../domain/bookmarks';
import { violatesAllergies } from '../domain/taste';
import { STORE_MEALS } from '../data/storeMeals';
import { recipeSourceLabel } from '../domain/social';
import { isIdea, minutesLabel } from '../domain/userRecipe';
import { costLabel } from '../domain/cost';
import { missingGear, needsTag } from '../domain/equipment';
import { budgetModeOn, perServingLabel, recipesCheapestFirst } from '../domain/budget';
import type { Recipe } from '../domain/types';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../components/ui';
import { ImportByLink, useRecipeImport } from '../components/ImportByLink';
import { LinkCard, Page, useWide } from '../components/layout';
import { t as tr } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

function origin(r: Recipe): string {
  const source = recipeSourceLabel(r);
  if (source) return source;
  if (r.source === 'ai') return tr('library.recipes.originAi');
  if (r.source === 'user') return isIdea(r) ? tr('library.recipes.originIdea') : tr('library.recipes.originRecipe');
  return '';
}

function RecipeRow({
  r,
  stars,
  bookmarked,
  liked,
  budget,
  unsafe,
}: {
  r: Recipe;
  stars?: number;
  bookmarked?: boolean;
  liked?: boolean;
  budget?: boolean;
  /** It has an allergen for whoever you're cooking for: said on every list, as Want to cook does. */
  unsafe?: boolean;
}) {
  const { t } = useT();
  // Budget mode: "about $2.40/serving (est.)" instead of the plain cost.
  const C = useColors();
  const cost = budget ? (perServingLabel(r) ? t('library.recipes.costEst', { cost: perServingLabel(r) }) : '') : costLabel(r);
  const gear = useAppData().profile.gear;
  const meta = [minutesLabel(r), cost, origin(r), needsTag(missingGear(r, gear))].filter(Boolean).join(' · ');
  return (
    <Link href={{ pathname: '/recipe/[id]', params: { id: r.id } }} asChild>
      <Pressable style={{ paddingVertical: 6 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontSize: 16, color: C.text }}>{r.title}</Text>
            {meta ? <Muted>{meta}</Muted> : null}
            {unsafe ? <Text style={{ fontSize: 13, color: C.danger }}>{t('library.recipes.unsafe')}</Text> : null}
            {r.notes ? (
              <Text style={{ fontSize: 13, color: C.muted, fontStyle: 'italic' }} numberOfLines={1}>
                {r.notes}
              </Text>
            ) : null}
          </View>
          <Row style={{ flexWrap: 'nowrap', gap: 6 }}>
            {bookmarked ? <Text accessibilityLabel={t('library.recipes.bookmarked')}>🔖</Text> : null}
            {liked ? (
              <Text accessibilityLabel={t('library.recipes.liked')} style={{ color: C.danger, fontSize: 15 }}>
                ♥
              </Text>
            ) : null}
            {stars ? <Text style={{ color: C.star, fontSize: 15 }}>{'★'.repeat(stars)}</Text> : null}
          </Row>
        </Row>
      </Pressable>
    </Link>
  );
}

// A Want to cook entry: what you'd still need to buy (or that it has an allergen
// for whoever you're cooking for), and ✕ to take it off the list.
function WantToCookRow({ e, stars, liked, onRemove }: { e: CookLaterEntry; stars?: number; liked?: boolean; onRemove: () => void }) {
  const { t } = useT();
  const C = useColors();
  const r = e.recipe;
  const ready = !e.unsafe && e.missing.length === 0;
  const status = e.unsafe ? t('library.recipes.unsafe') : missingLabel(e.missing);
  return (
    <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
      <Link href={{ pathname: '/recipe/[id]', params: { id: r.id } }} asChild>
        <Pressable style={{ paddingVertical: 6, flexShrink: 1, flexGrow: 1 }}>
          <Text style={{ fontSize: 16, color: C.text }}>{r.title}</Text>
          <Text style={{ fontSize: 13, color: e.unsafe ? C.danger : ready ? C.primary : C.muted }}>
            {[minutesLabel(r), status].filter(Boolean).join(' · ')}
          </Text>
        </Pressable>
      </Link>
      <Row style={{ flexWrap: 'nowrap', gap: 6 }}>
        {liked ? (
          <Text accessibilityLabel={t('library.recipes.liked')} style={{ color: C.danger, fontSize: 15 }}>
            ♥
          </Text>
        ) : null}
        {stars ? <Text style={{ color: C.star, fontSize: 15 }}>{'★'.repeat(stars)}</Text> : null}
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={t('library.recipes.removeFromWant', { title: r.title })} hitSlop={8}>
          <Text style={{ color: C.muted, fontSize: 18, paddingHorizontal: 6 }}>✕</Text>
        </Pressable>
      </Row>
    </Row>
  );
}

export default function MyRecipes() {
  const { t } = useT();
  const db = useSQLiteContext();
  const { allRecipes, savedRecipes, ratings, marks, markOf, items, profile, planningProfile, refresh } = useAppData();
  const wide = useWide();
  const imp = useRecipeImport();
  const starsOf = new Map(ratings.map((r) => [r.recipeId, r.stars]));
  // Budget mode: "Cheap eats" sorts each list by estimated cost per serving, low to high.
  const budgetOn = budgetModeOn(profile);
  const [cheapEats, setCheapEats] = useState(false);
  const order = (list: Recipe[]) => (budgetOn && cheapEats ? recipesCheapestFirst(list) : list);
  // Store meals you rated or marked stay listed even if you've since unpicked that store.
  const byId = new Map([...STORE_MEALS, ...allRecipes].map((r) => [r.id, r]));
  const recipesFor = (ids: string[]) => ids.map((id) => byId.get(id)).filter((r): r is Recipe => !!r);

  // Newest bookmark first, except that what you can make now comes first and
  // anything with an allergen for whoever you're cooking for goes last.
  const cookLater = cookLaterList(
    marks.filter((m) => m.bookmarked).map((m) => m.recipeId),
    (id) => byId.get(id),
    items,
    profile.staples,
    planningProfile.allergies,
  );
  const wantToCook = cookLater.map((e) => e.recipe);
  const liked = recipesFor(marks.filter((m) => m.liked).map((m) => m.recipeId));
  const favorites = recipesFor(
    ratings
      .filter((r) => r.stars >= 4)
      .sort((a, b) => b.stars - a.stars)
      .map((r) => r.recipeId),
  );
  // Saved recipes not already in one of the lists above.
  const listed = new Set([...wantToCook, ...liked, ...favorites]);
  const saved = savedRecipes.filter((r) => !listed.has(r));
  const others = recipesFor(ratings.filter((r) => r.stars < 4).map((r) => r.recipeId)).filter(
    (r) => !listed.has(r) && !saved.includes(r),
  );

  const row = (r: Recipe) => {
    const m = markOf(r.id);
    return (
      <RecipeRow
        key={r.id}
        r={r}
        stars={starsOf.get(r.id)}
        bookmarked={m?.bookmarked}
        liked={m?.liked}
        budget={budgetOn}
        unsafe={violatesAllergies(r, planningProfile.allergies)}
      />
    );
  };
  const add = () => router.push('/new-recipe');

  return (
    <Page title={t('library.recipes.title')} maxWidth={900} actions={<Button label={t('library.recipes.add')} onPress={add} />}>
      <Muted>{t('library.recipes.intro')}</Muted>
      {!wide && <Button label={t('library.recipes.add')} onPress={add} />}
      {budgetOn && (
        <Row>
          <Chip label={t('library.recipes.cheapEats')} active={cheapEats} onPress={() => setCheapEats(!cheapEats)} />
          <Muted>{cheapEats ? t('library.recipes.cheapestFirst') : t('library.recipes.sortByCost')}</Muted>
        </Row>
      )}
      <LinkCard href="/collections" title={t('library.recipes.browseTitle')} body={t('library.recipes.browseBody')} />

      <Card>
        <H2>{t('library.recipes.wantToCook')}</H2>
        {wantToCook.length === 0 ? (
          <Muted>{t('library.recipes.wantEmpty')}</Muted>
        ) : (
          cookLater.map((e) => (
            <WantToCookRow
              key={e.recipe.id}
              e={e}
              stars={starsOf.get(e.recipe.id)}
              liked={markOf(e.recipe.id)?.liked}
              onRemove={async () => {
                await setMark(db, e.recipe, { bookmarked: false });
                await refresh();
              }}
            />
          ))
        )}
      </Card>

      <Card>
        <H2>{t('library.recipes.likedTitle')}</H2>
        <Muted>{t('library.recipes.likedHelp')}</Muted>
        {liked.length === 0 ? <Muted>{t('library.recipes.likedEmpty')}</Muted> : order(liked).map(row)}
      </Card>

      <Card>
        <H2>{t('library.recipes.favorites')}</H2>
        {favorites.length === 0 ? <Muted>{t('library.recipes.favoritesEmpty')}</Muted> : order(favorites).map(row)}
      </Card>

      <ImportByLink imp={imp} />

      <Card>
        <H2>{t('library.recipes.saved')}</H2>
        {saved.length === 0 ? (
          <Muted>{t('library.recipes.savedEmpty')}</Muted>
        ) : (
          order(saved).map(row)
        )}
      </Card>

      {others.length > 0 && (
        <Card>
          <H2>{t('library.recipes.alsoRated')}</H2>
          {order(others).map(row)}
        </Card>
      )}
    </Page>
  );
}
