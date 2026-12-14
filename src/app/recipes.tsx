// "My recipes": what you want to cook (bookmarks), what you like (feeds your taste
// profile), favorites (4–5 stars), recipes saved from the web, AI, or added
// yourself, and everything you've rated.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { setMark } from '../db/repo';
import { cookLaterList, missingLabel, type CookLaterEntry } from '../domain/bookmarks';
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

function origin(r: Recipe): string {
  const source = recipeSourceLabel(r);
  if (source) return source;
  if (r.source === 'ai') return 'FridgeChef idea';
  if (r.source === 'user') return isIdea(r) ? 'Your idea' : 'Your recipe';
  return '';
}

function RecipeRow({ r, stars, bookmarked, liked, budget }: { r: Recipe; stars?: number; bookmarked?: boolean; liked?: boolean; budget?: boolean }) {
  // Budget mode: "about $2.40/serving (est.)" instead of the plain cost.
  const C = useColors();
  const cost = budget ? (perServingLabel(r) ? `${perServingLabel(r)} (est.)` : '') : costLabel(r);
  const gear = useAppData().profile.gear;
  const meta = [minutesLabel(r), cost, origin(r), needsTag(missingGear(r, gear))].filter(Boolean).join(' · ');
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
  const C = useColors();
  const r = e.recipe;
  const ready = !e.unsafe && e.missing.length === 0;
  const status = e.unsafe ? 'Has an allergen for who you’re cooking for' : missingLabel(e.missing);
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
          <Text accessibilityLabel="Liked" style={{ color: C.danger, fontSize: 15 }}>
            ♥
          </Text>
        ) : null}
        {stars ? <Text style={{ color: C.star, fontSize: 15 }}>{'★'.repeat(stars)}</Text> : null}
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${r.title} from Want to cook`} hitSlop={8}>
          <Text style={{ color: C.muted, fontSize: 18, paddingHorizontal: 6 }}>✕</Text>
        </Pressable>
      </Row>
    </Row>
  );
}

export default function MyRecipes() {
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
    return <RecipeRow key={r.id} r={r} stars={starsOf.get(r.id)} bookmarked={m?.bookmarked} liked={m?.liked} budget={budgetOn} />;
  };
  const add = () => router.push('/new-recipe');

  return (
    <Page title="My recipes" maxWidth={900} actions={<Button label="+ Add a recipe or idea" onPress={add} />}>
      <Muted>
        Bookmark what you want to cook, and like what you enjoy. Likes, ratings, and favorites shape what FridgeChef suggests next.
      </Muted>
      {!wide && <Button label="+ Add a recipe or idea" onPress={add} />}
      {budgetOn && (
        <Row>
          <Chip label="💵 Cheap eats" active={cheapEats} onPress={() => setCheapEats(!cheapEats)} />
          <Muted>{cheapEats ? 'Cheapest per serving first (est.)' : 'Sort by cost per serving'}</Muted>
        </Row>
      )}
      <LinkCard href="/collections" title="📚 Browse collections" body="Weeknight in 20, high-protein, cuisines, and more from the recipe bank" />

      <Card>
        <H2>🔖 Want to cook</H2>
        {wantToCook.length === 0 ? (
          <Muted>Tap Bookmark on any recipe, or add a dish you had out, and it shows up here. Ones you can make with what you have come first.</Muted>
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
        <H2>♥ Liked</H2>
        <Muted>These help build your taste profile.</Muted>
        {liked.length === 0 ? <Muted>Tap Like on a recipe you enjoy, or on a dish you add yourself.</Muted> : order(liked).map(row)}
      </Card>

      <Card>
        <H2>Favorites</H2>
        {favorites.length === 0 ? <Muted>Give a recipe 4 or 5 stars and it shows up here.</Muted> : order(favorites).map(row)}
      </Card>

      <ImportByLink imp={imp} />

      <Card>
        <H2>Saved</H2>
        {saved.length === 0 ? (
          <Muted>Recipes you add, import from a website, or save from AI ideas show up here.</Muted>
        ) : (
          order(saved).map(row)
        )}
      </Card>

      {others.length > 0 && (
        <Card>
          <H2>Also rated</H2>
          {order(others).map(row)}
        </Card>
      )}
    </Page>
  );
}
