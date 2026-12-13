// "My recipes": your cook-later bookmarks, favorites (4–5 stars), recipes saved
// from the web or AI, and everything you've rated.
// Your ratings and favorites are what the app uses to suggest similar food.

import { Pressable, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { setBookmarked } from '../db/repo';
import { cookLaterList, missingLabel, type CookLaterEntry } from '../domain/bookmarks';
import { recipeSourceLabel } from '../domain/social';
import type { Recipe } from '../domain/types';
import { C, Card, H2, Muted, Row } from '../components/ui';
import { ImportByLink, useRecipeImport } from '../components/ImportByLink';
import { Page } from '../components/layout';

function RecipeRow({ r, stars }: { r: Recipe; stars?: number }) {
  return (
    <Link href={{ pathname: '/recipe/[id]', params: { id: r.id } }} asChild>
      <Pressable style={{ paddingVertical: 6 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontSize: 16, color: C.text }}>{r.title}</Text>
            <Muted>
              {r.minutes} min
              {recipeSourceLabel(r) ? ` · ${recipeSourceLabel(r)}` : r.source === 'ai' ? ' · FridgeChef idea' : ''}
            </Muted>
          </View>
          {stars ? <Text style={{ color: '#E0A100', fontSize: 15 }}>{'★'.repeat(stars)}</Text> : null}
        </Row>
      </Pressable>
    </Link>
  );
}

function CookLaterRow({ e, onRemove }: { e: CookLaterEntry; onRemove: () => void }) {
  const r = e.recipe;
  const ready = !e.unsafe && e.missing.length === 0;
  return (
    <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
      <Link href={{ pathname: '/recipe/[id]', params: { id: r.id } }} asChild>
        <Pressable style={{ paddingVertical: 6, flexShrink: 1, flexGrow: 1 }}>
          <Text style={{ fontSize: 16, color: C.text }}>{r.title}</Text>
          <Text style={{ fontSize: 13, color: e.unsafe ? C.danger : ready ? C.primary : C.muted }}>
            {r.minutes} min · {e.unsafe ? 'Has an allergen for who you’re cooking for' : missingLabel(e.missing)}
          </Text>
        </Pressable>
      </Link>
      <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${r.title} from cook later`} hitSlop={8}>
        <Text style={{ color: C.muted, fontSize: 18, paddingHorizontal: 6 }}>✕</Text>
      </Pressable>
    </Row>
  );
}

export default function MyRecipes() {
  const db = useSQLiteContext();
  const { allRecipes, savedRecipes, ratings, bookmarks, findRecipe, items, profile, planningProfile, refresh } = useAppData();
  const cookLater = cookLaterList(bookmarks, findRecipe, items, profile.staples, planningProfile.allergies);
  const imp = useRecipeImport();
  const starsOf = new Map(ratings.map((r) => [r.recipeId, r.stars]));
  const byId = new Map(allRecipes.map((r) => [r.id, r]));
  const favorites = ratings
    .filter((r) => r.stars >= 4)
    .sort((a, b) => b.stars - a.stars)
    .map((r) => byId.get(r.recipeId))
    .filter((r): r is Recipe => !!r);
  const saved = savedRecipes.filter((r) => !favorites.includes(r));
  const others = ratings
    .filter((r) => r.stars < 4)
    .map((r) => byId.get(r.recipeId))
    .filter((r): r is Recipe => !!r && !saved.includes(r));

  return (
    <Page title="My recipes" maxWidth={900}>
      <Muted>Rate what you cook. Favorites and the recipes you save shape what FridgeChef suggests next.</Muted>
      <ImportByLink imp={imp} />

      <Card>
        <H2>🔖 Cook later</H2>
        {cookLater.length === 0 ? (
          <Muted>Tap “Cook later” on any recipe to keep it here. Ones you can make with what you have show first.</Muted>
        ) : (
          cookLater.map((e) => (
            <CookLaterRow
              key={e.recipe.id}
              e={e}
              onRemove={async () => {
                await setBookmarked(db, e.recipe, false);
                await refresh();
              }}
            />
          ))
        )}
      </Card>

      <Card>
        <H2>Favorites</H2>
        {favorites.length === 0 ? (
          <Muted>Give a recipe 4 or 5 stars and it shows up here.</Muted>
        ) : (
          favorites.map((r) => <RecipeRow key={r.id} r={r} stars={starsOf.get(r.id)} />)
        )}
      </Card>

      <Card>
        <H2>Saved</H2>
        {saved.length === 0 ? (
          <Muted>Recipes you import from a website or save from AI ideas show up here.</Muted>
        ) : (
          saved.map((r) => <RecipeRow key={r.id} r={r} stars={starsOf.get(r.id)} />)
        )}
      </Card>

      {others.length > 0 && (
        <Card>
          <H2>Also rated</H2>
          {others.map((r) => (
            <RecipeRow key={r.id} r={r} stars={starsOf.get(r.id)} />
          ))}
        </Card>
      )}
    </Page>
  );
}
