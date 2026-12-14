// "Tonight": the main screen. Open the app → see what to cook, expiring food first.
// Phones: one column. Wide screens: suggestions in a grid, everything else in a side column.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData, pendingRecipes } from '../../state';
import { withVersions } from '../../domain/bankVersions';
import { bankCoverage } from '../../domain/bankFirst';
import { expiringItems, suggest, unlockSuggestions } from '../../domain/matcher';
import { adjacentSuggestions, buildTaste } from '../../domain/taste';
import { minutesLabel } from '../../domain/userRecipe';
import { shouldSuggestFreezing } from '../../domain/shelfLife';
import type { Filters, Recipe, Style, Suggestion } from '../../domain/types';
import { budgetModeOn, cheapestFirst, perServingLabel } from '../../domain/budget';
import { aiConfigured, generateRecipes } from '../../ai/client';
import { listStores, storeName } from '../../data/storeMeals';
import { recipeSourceLabel } from '../../domain/social';
import { addToShopping, applyChanges, freezeItem } from '../../db/repo';
import { defaultStyle } from '../../domain/nutrition';
import { CookingFor } from '../../components/CookingFor';
import { MoneySavedCard } from '../../components/MoneySavedCard';
import { PlanReminderCard } from '../../components/PlanReminderCard';
import { TonightCook } from '../../components/TonightCook';
import { LeftoverRemixCard } from '../../components/LeftoverRemix';
import { RecipeTypePicker } from '../../components/RecipeTypePicker';
import { SeasonalPicks } from '../../components/SeasonalPicks';
import { useFirstRunRedirect } from '../../components/useFirstRun';
import { amountAfterUse, describeAmount } from '../../domain/inventory';
import { cookLaterList, missingLabel } from '../../domain/bookmarks';
import { missingGear, needsTag } from '../../domain/equipment';
import { Button, useColors, Card, Chip, ExpiryBadge, H2, Input, Muted, Row } from '../../components/ui';
import { Columns, Grid, LinkCard, Page, Segmented, SectionTitle, useMainColumns, useWide, type PressState } from '../../components/layout';
import { makeStyles } from '../../components/useTheme';

const TIME_OPTS = [
  { label: '15 min', value: 15 as number | undefined },
  { label: '30 min', value: 30 },
  { label: '45 min', value: 45 },
  { label: 'Any', value: undefined },
];
const ING_OPTS = [
  { label: '2', value: 2 as number | undefined },
  { label: '3', value: 3 },
  { label: 'Any', value: undefined },
];
const BUY_OPTS = [
  { label: 'Only what I have', value: 0 },
  { label: 'Buy up to 1', value: 1 },
  { label: 'Buy up to 2', value: 2 },
  { label: 'Buy up to 3', value: 3 },
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function Tonight() {
  const t = useTonightStyles();
  const C = useColors();
  const db = useSQLiteContext();
  const data = useAppData();
  useFirstRunRedirect(); // a fresh start opens the setup once
  const wide = useWide();
  const cols = useMainColumns(360, 280);
  // planningProfile includes the allergies of whoever you're cooking for.
  const { items, planningProfile: profile, tasteRatings: ratings, allRecipes, bankVersions, appSettings, ready } = data;
  // Links can ask for ideas, e.g. "Get copycat ideas" on a favorite restaurant.
  const params = useLocalSearchParams<{ ask?: string; buy?: string }>();
  const [filters, setFilters] = useState<Filters>({ canBuy: Math.min(3, Math.max(0, Number(params.buy) || 0)) });
  const [ask, setAsk] = useState(params.ask ?? '');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string>();
  const [aiRecipes, setAiRecipes] = useState<Recipe[]>([]);
  const [tryNext, setTryNext] = useState<{ ingredient: string; why: string }[]>([]);
  const [style, setStyle] = useState<Style>(defaultStyle(profile.goal));
  const [listNote, setListNote] = useState<string>();
  const [showAll, setShowAll] = useState<Record<number, boolean>>({});
  const [moreFor, setMoreFor] = useState<number>();
  const [moreError, setMoreError] = useState<string>();
  // "Only recipes I have the gear for": on by default once you've set your kitchen gear.
  const [gearOnly, setGearOnly] = useState(true);
  const gear = profile.gear;

  const leftovers = useMemo(
    () => items.filter((i) => i.category === 'leftovers').sort((a, b) => a.expiresAt.localeCompare(b.expiresAt)),
    [items],
  );
  const expiring = useMemo(
    () => expiringItems(items, profile.expiryWarnDays).filter((i) => i.category !== 'leftovers'),
    [items, profile],
  );
  // Budget mode: "Cheap eats" sorts cheapest first (food you have counts as free).
  const budgetOn = budgetModeOn(profile);
  const [cheapEats, setCheapEats] = useState(false);
  const cheapSort = budgetOn && cheapEats;
  const allSuggestions = useMemo(() => {
    // Bank dishes come in their 20-minute or high-protein version when the filters call for it.
    const ranked = suggest([...aiRecipes, ...withVersions(allRecipes, bankVersions, filters)], items, profile, ratings, filters);
    return cheapSort ? cheapestFirst(ranked) : ranked;
  }, [aiRecipes, allRecipes, bankVersions, items, profile, ratings, filters, cheapSort]);
  const suggestions = useMemo(
    () => (gear && gearOnly ? allSuggestions.filter((sg) => missingGear(sg.recipe, gear).length === 0) : allSuggestions),
    [allSuggestions, gear, gearOnly],
  );
  // Few good matches in the recipe bank for what you have: offer AI ideas.
  // The cutoff is set on the admin screen (Taste → Admin).
  const coverage = useMemo(
    () => bankCoverage(suggestions, items, appSettings.aiOfferMinGoodMatches),
    [suggestions, items, appSettings.aiOfferMinGoodMatches],
  );
  const unlocks = useMemo(
    () => (filters.canBuy > 0 ? [] : unlockSuggestions(allRecipes, items, profile).slice(0, 3)),
    [allRecipes, items, profile, filters.canBuy],
  );
  const adjacent = useMemo(
    () => adjacentSuggestions(buildTaste(profile, ratings), items.map((i) => i.name)).slice(0, 2),
    [profile, ratings, items],
  );
  // Your Want to cook list, minus anything with an allergen for whoever you're cooking for.
  const { marks, findRecipe } = data;
  const bookmarkIds = useMemo(() => marks.filter((m) => m.bookmarked).map((m) => m.recipeId), [marks]);
  const cookLater = useMemo(
    () => cookLaterList(bookmarkIds, findRecipe, items, profile.staples, profile.allergies).filter((e) => !e.unsafe),
    [bookmarkIds, findRecipe, items, profile],
  );
  const bookmarked = useMemo(() => new Set(bookmarkIds), [bookmarkIds]);
  // A 20-minute or high-protein version counts as bookmarked when its dish is.
  const isBookmarked = (r: Recipe) => bookmarked.has(r.id) || (!!r.variantOf && bookmarked.has(r.variantOf));

  // Run a linked request once, when the app's data is ready.
  const askedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!ready || !params.ask || askedFor.current === params.ask || !aiConfigured()) return;
    askedFor.current = params.ask;
    setAsk(params.ask);
    const next = params.buy ? { ...filters, canBuy: Math.min(3, Math.max(0, Number(params.buy) || 0)) } : filters;
    setFilters(next);
    getAiIdeas(params.ask, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, params.ask, params.buy]);

  async function getAiIdeas(requestOverride?: string, filtersOverride?: Filters) {
    setAiLoading(true);
    setAiError(undefined);
    try {
      const ratedTitles = new Map(allRecipes.map((r) => [r.id, r.title]));
      const res = await generateRecipes({
        inventory: items,
        profile,
        ratings,
        ratedTitles,
        recentCooks: data.recentCooks,
        filters: filtersOverride ?? filters,
        request: (requestOverride ?? ask).trim() || undefined,
        style,
      });
      res.recipes.forEach((r) => pendingRecipes.put(r));
      setAiRecipes(res.recipes);
      setTryNext(res.tryNext);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : String(e));
    } finally {
      setAiLoading(false);
    }
  }

  /** Ask the AI for recipes that need exactly `n` things from the store. */
  async function getMoreFor(n: number) {
    setMoreFor(n);
    setMoreError(undefined);
    try {
      const ratedTitles = new Map(allRecipes.map((r) => [r.id, r.title]));
      const res = await generateRecipes({
        inventory: items,
        profile,
        ratings,
        ratedTitles,
        recentCooks: data.recentCooks,
        filters: { ...filters, canBuy: n, exactBuy: true },
        style,
      });
      res.recipes.forEach((r) => pendingRecipes.put(r));
      setAiRecipes((prev) => [...res.recipes, ...prev.filter((p) => !res.recipes.some((r) => r.id === p.id))]);
    } catch (e) {
      setMoreError(e instanceof Error ? e.message : String(e));
    } finally {
      setMoreFor(undefined);
    }
  }

  if (!ready) return <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />;

  const now = new Date();
  const subtitle =
    `${WEEKDAYS[now.getDay()]}, ${MONTHS[now.getMonth()]} ${now.getDate()}` +
    (items.length ? ` · ${items.length} thing${items.length === 1 ? '' : 's'} in your kitchen` : '');

  // ---------- Pieces ----------

  const leftoversCard = leftovers.length > 0 && (
    <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
      <H2>Eat your leftovers first</H2>
      {leftovers.map((i) => (
        <Row key={i.id} style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>
            {i.name.replace(/^leftover /, '')} · {describeAmount(i)} serving{i.count === 1 ? '' : 's'}
          </Text>
          <Row>
            <Chip
              label="Ate one"
              onPress={async () => {
                await applyChanges(db, [amountAfterUse(i, 'all')]);
                await data.refresh();
              }}
            />
            <ExpiryBadge expiresAt={i.expiresAt} />
          </Row>
        </Row>
      ))}
    </Card>
  );

  // Bookmarked recipes you can make now, or with one thing from the store.
  const cookLaterShown = cookLater.filter((e) => e.missing.length <= 1).slice(0, 3);
  const cookLaterCard = cookLaterShown.length > 0 && (
    <Card>
      <H2>🔖 From your Want to cook list</H2>
      {cookLaterShown.map((e) => (
        <Pressable
          key={e.recipe.id}
          accessibilityRole="link"
          onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: e.recipe.id } })}
        >
          <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>{e.recipe.title}</Text>
            <Text style={{ fontSize: 13, color: e.missing.length ? C.muted : C.primary }}>{missingLabel(e.missing)}</Text>
          </Row>
        </Pressable>
      ))}
      {cookLater.length > cookLaterShown.length && (
        <Pressable onPress={() => router.push('/recipes')} accessibilityRole="link">
          <Text style={{ color: C.primary, fontWeight: '600' }}>See all {cookLater.length} ›</Text>
        </Pressable>
      )}
    </Card>
  );

  const expiringCard = expiring.length > 0 && (
    <Card style={{ backgroundColor: C.warnSoft, borderColor: C.warnBorder }}>
      <H2>Use these up soon</H2>
      {expiring.map((i) => (
        <Row key={i.id} style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>{i.name}</Text>
          <Row>
            {shouldSuggestFreezing(i.category, i.location, i.expiresAt, profile.expiryWarnDays) && (
              <Pressable
                onPress={async () => {
                  await freezeItem(db, i);
                  await data.refresh();
                }}
              >
                <Text style={{ color: C.primary, fontWeight: '600' }}>Freeze it</Text>
              </Pressable>
            )}
            <ExpiryBadge expiresAt={i.expiresAt} estimated={i.expiryEstimated} />
          </Row>
        </Row>
      ))}
    </Card>
  );

  const filterBar = (
    <View style={wide ? t.filterBarWide : t.filterBar}>
      <Segmented label="Time" options={TIME_OPTS} value={filters.maxMinutes} onChange={(v) => setFilters({ ...filters, maxMinutes: v })} />
      <Segmented
        label="Ingredients"
        options={ING_OPTS}
        value={filters.maxIngredients}
        onChange={(v) => setFilters({ ...filters, maxIngredients: v })}
      />
      <Segmented label="Shopping" options={BUY_OPTS} value={filters.canBuy} onChange={(v) => setFilters({ ...filters, canBuy: v })} />
      <View style={{ width: '100%' }}>
        <RecipeTypePicker value={filters.types ?? []} onChange={(types) => setFilters({ ...filters, types })} />
      </View>
      {gear && (
        <Row>
          <Chip label={gearOnly ? '✓ Only recipes I have the gear for' : 'Only recipes I have the gear for'} active={gearOnly} onPress={() => setGearOnly(!gearOnly)} />
        </Row>
      )}
      {budgetOn && (
        <Row>
          <Chip label="💵 Cheap eats" active={cheapEats} onPress={() => setCheapEats(!cheapEats)} />
          <Muted>{cheapEats ? 'Cheapest per serving first (est.)' : 'Budget mode: cheaper dinners rank higher'}</Muted>
        </Row>
      )}
    </View>
  );

  // Group by how many things you'd need to buy, so "Buy up to 3" keeps
  // everything from "Buy up to 2" and shows what the extra item unlocks.
  // Most to buy first: picking "Buy up to 3" leads with what the 3rd item unlocks.
  const groups = Array.from({ length: filters.canBuy + 1 }, (_, i) => filters.canBuy - i).map((n) => ({
    n,
    list: suggestions.filter((sg) => sg.missing.length === n),
  }));
  const perGroup = wide ? cols * (filters.canBuy ? 2 : 4) : filters.canBuy ? 6 : 12;
  const groupTitle = (n: number) =>
    n === 0 ? 'Ready now, nothing to buy' : `Buy ${n} thing${n === 1 ? '' : 's'}`;
  const suggestionsBlock =
    items.length === 0 ? null : (
      <View style={{ gap: 12 }}>
        <SectionTitle right={suggestions.length ? <Muted>{suggestions.length} ideas</Muted> : undefined}>
          {suggestions.length ? 'You can make' : 'No matches with these filters'}
        </SectionTitle>
        {allSuggestions.length > suggestions.length && (
          <Muted>
            {allSuggestions.length - suggestions.length} more need gear you haven&apos;t marked. Turn off “Only recipes I have the gear for” to see
            them.
          </Muted>
        )}
        {suggestions.length === 0 && filters.canBuy === 0 && (
          <Muted>
            Try “Buy up to 1” under Shopping{filters.types?.length ? ', pick fewer kinds of recipe' : ''}, or loosen the time or ingredient
            limits.
          </Muted>
        )}
        {coverage.offerAi && aiConfigured() && aiRecipes.length === 0 && (
          <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
            <Text style={{ color: C.text }}>
              {coverage.good === 0
                ? 'No great matches for what you have yet.'
                : `Only ${coverage.good} great match${coverage.good === 1 ? '' : 'es'} for what you have.`}{' '}
              Want a few fresh ideas made for your food?
            </Text>
            <Button label={aiLoading ? 'Thinking…' : '✨ Get fresh ideas'} onPress={() => getAiIdeas()} disabled={aiLoading} />
            {aiError && <Text style={{ color: C.danger }}>{aiError}</Text>}
          </Card>
        )}
        {groups.map(({ n, list }) => {
          if (filters.canBuy === 0) {
            const shown = showAll[0] ? list : list.slice(0, perGroup);
            return (
              <View key={n} style={{ gap: 12 }}>
                <Grid columns={cols}>
                  {shown.map((sg) => (
                    <SuggestionCard key={sg.recipe.id} sg={sg} bookmarked={isBookmarked(sg.recipe)} gear={gear} showCost={budgetOn} />
                  ))}
                </Grid>
                {list.length > shown.length && (
                  <Button label={`Show all ${list.length}`} kind="secondary" onPress={() => setShowAll({ ...showAll, 0: true })} />
                )}
              </View>
            );
          }
          const shown = showAll[n] ? list : list.slice(0, perGroup);
          const thin = n > 0 && list.length < 3;
          return (
            <View key={n} style={{ gap: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: C.text }}>{groupTitle(n)}</Text>
                <Muted>{list.length}</Muted>
              </Row>
              {list.length === 0 && (
                <Muted>
                  {n === 0
                    ? 'Nothing you can make with only what you have right now.'
                    : `None of your recipes need exactly ${n} more thing${n === 1 ? '' : 's'}.`}
                </Muted>
              )}
              {shown.length > 0 && (
                <Grid columns={cols}>
                  {shown.map((sg) => (
                    <SuggestionCard key={sg.recipe.id} sg={sg} bookmarked={isBookmarked(sg.recipe)} gear={gear} showCost={budgetOn} />
                  ))}
                </Grid>
              )}
              <Row>
                {list.length > shown.length && (
                  <Chip label={`Show all ${list.length}`} onPress={() => setShowAll({ ...showAll, [n]: true })} />
                )}
                {thin && aiConfigured() && (
                  <Chip
                    label={moreFor === n ? 'Thinking…' : `✨ Find ideas that need ${n} more`}
                    onPress={() => moreFor === undefined && getMoreFor(n)}
                  />
                )}
              </Row>
            </View>
          );
        })}
        {moreError && <Text style={{ color: C.danger }}>{moreError}</Text>}
      </View>
    );

  const emptyKitchen = items.length === 0 && (
    <Card style={wide ? { padding: 28, gap: 10 } : undefined}>
      <H2>Your kitchen is empty</H2>
      <Muted>Add what you have, and dinner ideas show up here.</Muted>
      <Row>
        <Button label="Add food" onPress={() => router.push('/fridge')} />
        {wide && <Button label="Scan a receipt" kind="secondary" onPress={() => router.push('/scan')} />}
      </Row>
    </Card>
  );

  const aiCard = aiConfigured() && (
    <Card>
      <H2>Ask for something specific</H2>
      <Segmented
        options={[
          { label: 'Lighter', value: 'lighter' as Style },
          { label: 'Classic', value: 'classic' as Style },
          { label: 'Hearty', value: 'hearty' as Style },
        ]}
        value={style}
        onChange={setStyle}
      />
      <Input value={ask} onChangeText={setAsk} placeholder="e.g. something creative, or a cheap Chipotle bowl" returnKeyType="go" onSubmitEditing={() => getAiIdeas()} />
      <Button label={aiLoading ? 'Thinking…' : 'Get fresh ideas'} onPress={() => getAiIdeas()} disabled={aiLoading} />
      {aiError && <Text style={{ color: C.danger }}>{aiError}</Text>}
    </Card>
  );

  const unlocksCard = unlocks.length > 0 && (
    <Card>
      <H2>Worth picking up</H2>
      {unlocks.map((u) => (
        <Row key={u.ingredient} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ fontSize: 14, color: C.text, flex: 1 }}>
            <Text style={{ fontWeight: '600' }}>{u.ingredient}</Text> unlocks {u.unlocks.length} {u.unlocks.length === 1 ? 'recipe' : 'recipes'}:{' '}
            {u.unlocks.slice(0, 3).join(', ')}
          </Text>
          <Chip
            label="+ List"
            onPress={async () => {
              const n = await addToShopping(db, [{ name: u.ingredient, reason: `unlocks ${u.unlocks.length} recipes` }]);
              setListNote(n ? `Added ${u.ingredient} to your list` : `${u.ingredient} is already on your list`);
              await data.refresh();
            }}
          />
        </Row>
      ))}
      {listNote && <Text style={{ color: C.primary }}>{listNote}</Text>}
    </Card>
  );

  const likeCard = (adjacent.length > 0 || tryNext.length > 0) && (
    <Card>
      <H2>You might like</H2>
      {adjacent.map((a) => (
        <Text key={a.name} style={{ fontSize: 14, color: C.text }}>
          <Text style={{ fontWeight: '600' }}>{a.name}</Text>, since you like {a.because}: {a.why}.
        </Text>
      ))}
      {tryNext.map((x) => (
        <Text key={x.ingredient} style={{ fontSize: 14, color: C.text }}>
          <Text style={{ fontWeight: '600' }}>{x.ingredient}</Text>: {x.why}
        </Text>
      ))}
    </Card>
  );

  const shortcuts = (
    <View style={{ gap: 10 }}>
      <LinkCard href="/plan" title="Plan the week" body="A dinner for each night, using what expires first" />
      <LinkCard href="/meal-prep" title="Meal prep" body="Batch-cook a few dishes for the week" />
      <LinkCard
        href="/store-meals"
        title="Store meals"
        body={
          profile.myStores.length
            ? `Easy dinners from ${listStores(profile.myStores)}`
            : "Dinner from 2-3 things at Trader Joe's, Costco, Aldi, and more"
        }
      />
      <LinkCard
        href="/import"
        title="Find recipes on your sites"
        body={profile.favoriteSites.length ? `Search ${profile.favoriteSites.slice(0, 2).join(', ')} or import a link` : 'Import any recipe by link'}
      />
      <LinkCard
        href="/videos"
        title="Recipe videos"
        body={
          profile.favoriteCreators.length
            ? `New from ${profile.favoriteCreators.slice(0, 2).map((c) => c.name).join(', ')}, or search YouTube`
            : 'Recipes from YouTube and Instagram creators'
        }
      />
    </View>
  );

  const stats = (
    <>
      {data.today.meals > 0 && (
        <Muted>
          Today: ≈{data.today.kcal} kcal · {data.today.protein} g protein
          {profile.proteinTarget ? ` of ${profile.proteinTarget} g` : ''} from {data.today.meals} meal{data.today.meals === 1 ? '' : 's'} logged
        </Muted>
      )}
      {data.stats.used + data.stats.tossed > 0 && (
        <Muted>
          You&apos;ve used {data.stats.used} of {data.stats.used + data.stats.tossed} items before they went bad.
        </Muted>
      )}
      {data.stats.used + data.stats.tossed > 0 && (
        <Pressable onPress={() => router.push('/report')} accessibilityRole="link">
          <Text style={{ color: C.primary, fontWeight: '600' }}>See your food report ›</Text>
        </Pressable>
      )}
    </>
  );

  // ---------- Layout ----------

  if (!wide) {
    return (
      <Page>
        <TonightCook />
        <PlanReminderCard />
        {leftoversCard}
        <LeftoverRemixCard />
        {expiringCard}
        {cookLaterCard}
        {emptyKitchen}
        <CookingFor />
        {filterBar}
        {suggestionsBlock}
        <SeasonalPicks />
        {aiCard}
        {unlocksCard}
        {likeCard}
        <MoneySavedCard />
        {shortcuts}
        {stats}
      </Page>
    );
  }

  return (
    <Page title="Tonight" subtitle={subtitle}>
      <Columns
        main={
          <>
            <TonightCook />
            {emptyKitchen}
            {items.length > 0 && (
              <Card style={{ gap: 12 }}>
                <CookingFor />
                {filterBar}
              </Card>
            )}
            {suggestionsBlock}
          </>
        }
        side={
          <>
            <PlanReminderCard />
            {leftoversCard}
            <LeftoverRemixCard />
            {expiringCard}
            {cookLaterCard}
            <SeasonalPicks />
            {aiCard}
            {unlocksCard}
            {likeCard}
            <MoneySavedCard />
            {shortcuts}
            {stats}
          </>
        }
      />
    </Page>
  );
}

function SuggestionCard({ sg, bookmarked, gear, showCost }: { sg: Suggestion; bookmarked?: boolean; gear?: string[]; showCost?: boolean }) {
  const t = useTonightStyles();
  const C = useColors();
  const r = sg.recipe;
  const needs = needsTag(missingGear(r, gear));
  const cost = showCost ? perServingLabel(r) : '';
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: r.id } })}
      style={({ hovered }: PressState) => [t.sCard, hovered && t.sCardHover]}
    >
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, flexShrink: 1 }}>{r.title}</Text>
          <Text style={{ fontSize: 13, color: C.muted }}>{minutesLabel(r)}</Text>
        </Row>
        <Row>
          {bookmarked && <Tag label="🔖 Want to cook" />}
          {r.kind === 'assembly' && <Tag label="No recipe needed" />}
          {r.source === 'ai' && <Tag label="New idea" />}
          {r.source === 'user' && <Tag label="Your recipe" />}
          {r.copycat && <Tag label={`${r.copycat.restaurant}-style`} />}
          {r.store && <Tag label={`${storeName(r.store)} meal`} />}
          {recipeSourceLabel(r) && <Tag label={recipeSourceLabel(r)!} />}
          {needs && <Tag label={needs} warn />}
        </Row>
        {cost ? <Text style={{ color: C.primary, fontSize: 13 }}>💵 {cost} (est.)</Text> : null}
        {r.why && <Text style={{ color: C.text, fontStyle: 'italic', fontSize: 14 }}>{r.why}</Text>}
        {sg.reasons.map((reason) => (
          <Text key={reason} style={{ color: C.muted, fontSize: 13 }}>
            • {reason}
          </Text>
        ))}
    </Pressable>
  );
}

function Tag({ label, warn }: { label: string; warn?: boolean }) {
  const C = useColors();
  return (
    <View style={{ backgroundColor: warn ? C.warnSoft : C.primarySoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
      <Text style={{ color: warn ? C.warn : C.primary, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

const useTonightStyles = makeStyles((C) => ({
  filterBar: { gap: 10 },
  filterBarWide: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  sCard: {
    flex: 1,
    backgroundColor: C.card,
    borderRadius: 14,
    padding: 14,
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  sCardHover: { borderColor: C.primary },
}));
