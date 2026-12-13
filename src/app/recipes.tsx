// "My recipes": what you want to cook (bookmarks), what you like (feeds your taste
// profile), favorites (4–5 stars), recipes saved from the web, AI, or added
// yourself, and everything you've rated.

import { Pressable, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { useAppData } from '../state';
import { STORE_MEALS } from '../data/storeMeals';
import { recipeSourceLabel } from '../domain/social';
import { isIdea, minutesLabel } from '../domain/userRecipe';
import type { Recipe } from '../domain/types';
import { Button, C, Card, H2, Muted, Row } from '../components/ui';
import { ImportByLink, useRecipeImport } from '../components/ImportByLink';
import { Page, useWide } from '../components/layout';

function origin(r: Recipe): string {
  const source = recipeSourceLabel(r);
  if (source) return source;
  if (r.source === 'ai') return 'FridgeChef idea';
  if (r.source === 'user') return isIdea(r) ? 'Your idea' : 'Your recipe';
  return '';
}

function RecipeRow({ r, stars, bookmarked, liked }: { r: Recipe; stars?: number; bookmarked?: boolean; liked?: boolean }) {
  const meta = [minutesLabel(r), origin(r)].filter(Boolean).join(' · ');
  return (
    <Link href={{ pathname: '/recipe/[id]', params: { id: r.id } }} asChild>
      <Pressable style={{ paddingVertical: 6 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontSize: 16, color: C.text }}>{r.title}</Text>
            {meta ? <Muted>{meta}</Muted> : null}
            {r.notes ? (
              <Text style={{ fontSize: 13, color: C.muted, fontStyle: 'italic' }} numberOfLines={1}>
                {r.notes}
              </Text>
            ) : null}
          </View>
          <Row style={{ flexWrap: 'nowrap', gap: 6 }}>
            {bookmarked ? <Text accessibilityLabel="Bookmarked">🔖</Text> : null}
            {liked ? (
              <Text accessibilityLabel="Liked" style={{ color: C.danger, fontSize: 15 }}>
                ♥
              </Text>
            ) : null}
            {stars ? <Text style={{ color: '#E0A100', fontSize: 15 }}>{'★'.repeat(stars)}</Text> : null}
          </Row>
        </Row>
      </Pressable>
    </Link>
  );
}

export default function MyRecipes() {
  const { allRecipes, savedRecipes, ratings, marks, markOf } = useAppData();
  const wide = useWide();
  const imp = useRecipeImport();
  const starsOf = new Map(ratings.map((r) => [r.recipeId, r.stars]));
  // Store meals you rated or marked stay listed even if you've since unpicked that store.
  const byId = new Map([...STORE_MEALS, ...allRecipes].map((r) => [r.id, r]));
  const recipesFor = (ids: string[]) => ids.map((id) => byId.get(id)).filter((r): r is Recipe => !!r);

  const wantToCook = recipesFor(marks.filter((m) => m.bookmarked).map((m) => m.recipeId));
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
    return <RecipeRow key={r.id} r={r} stars={starsOf.get(r.id)} bookmarked={m?.bookmarked} liked={m?.liked} />;
  };
  const add = () => router.push('/new-recipe');

  return (
    <Page title="My recipes" maxWidth={900} actions={<Button label="+ Add a recipe or idea" onPress={add} />}>
      <Muted>
        Bookmark what you want to cook, and like what you enjoy. Likes, ratings, and favorites shape what FridgeChef suggests next.
      </Muted>
      {!wide && <Button label="+ Add a recipe or idea" onPress={add} />}

      <Card>
        <H2>🔖 Want to cook</H2>
        {wantToCook.length === 0 ? (
          <Muted>Tap Bookmark on any recipe, or add a dish you had out, and it shows up here.</Muted>
        ) : (
          wantToCook.map(row)
        )}
      </Card>

      <Card>
        <H2>♥ Liked</H2>
        <Muted>These help build your taste profile.</Muted>
        {liked.length === 0 ? <Muted>Tap Like on a recipe you enjoy, or on a dish you add yourself.</Muted> : liked.map(row)}
      </Card>

      <Card>
        <H2>Favorites</H2>
        {favorites.length === 0 ? <Muted>Give a recipe 4 or 5 stars and it shows up here.</Muted> : favorites.map(row)}
      </Card>

      <ImportByLink imp={imp} />

      <Card>
        <H2>Saved</H2>
        {saved.length === 0 ? (
          <Muted>Recipes you add, import from a website, or save from AI ideas show up here.</Muted>
        ) : (
          saved.map(row)
        )}
      </Card>

      {others.length > 0 && (
        <Card>
          <H2>Also rated</H2>
          {others.map(row)}
        </Card>
      )}
    </Page>
  );
}
