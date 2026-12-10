// "My recipes": favorites (4–5 stars), recipes saved from the web or AI, and everything you've rated.
// Your ratings and favorites are what the app uses to suggest similar food.

import { Pressable, ScrollView, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { useAppData } from '../state';
import { siteName } from '../domain/recipeImport';
import type { Recipe } from '../domain/types';
import { Button, C, Card, H1, H2, Muted, Row } from '../components/ui';

function RecipeRow({ r, stars }: { r: Recipe; stars?: number }) {
  return (
    <Link href={{ pathname: '/recipe/[id]', params: { id: r.id } }} asChild>
      <Pressable style={{ paddingVertical: 6 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ fontSize: 16, color: C.text }}>{r.title}</Text>
            <Muted>
              {r.minutes} min
              {r.sourceUrl ? ` · ${siteName(r.sourceUrl)}` : r.source === 'ai' ? ' · FridgeChef idea' : ''}
            </Muted>
          </View>
          {stars ? <Text style={{ color: '#E0A100', fontSize: 15 }}>{'★'.repeat(stars)}</Text> : null}
        </Row>
      </Pressable>
    </Link>
  );
}

export default function MyRecipes() {
  const { allRecipes, savedRecipes, ratings } = useAppData();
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
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
      <H1>My recipes</H1>
      <Muted>Rate what you cook. Favorites and the recipes you save shape what FridgeChef suggests next.</Muted>
      <Button label="Add a recipe from a website" kind="secondary" onPress={() => router.push('/import')} />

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
    </ScrollView>
  );
}
