// "Tonight": the main screen. Open the app → see what to cook, expiring food first.
// Phones: one column. Wide screens: suggestions in a grid, everything else in a side column.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from '../../db/context';
import { useAppData, pendingRecipes } from '../../state';
import { withVersions } from '../../domain/bankVersions';
import { bankCoverage } from '../../domain/bankFirst';
import { expiringItems, suggest, unlockSuggestions } from '../../domain/matcher';
import { adjacentSuggestions, buildTaste } from '../../domain/taste';
import { minutesLabel } from '../../domain/userRecipe';
import { shouldSuggestFreezing } from '../../domain/shelfLife';
import { suggestFreezingBake } from '../../domain/bakeKeeping';
import type { Filters, Recipe, Style, Suggestion } from '../../domain/types';
import { budgetModeOn, cheapestFirst, perServingLabel } from '../../domain/budget';
import { proteinFirstOn, proteinLabel } from '../../domain/protein';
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
import { SweetRescueCard } from '../../components/SweetRescue';
import { RecipeTypePicker } from '../../components/RecipeTypePicker';
import { MEALS, mealAt, typesForMeal, type MealId } from '../../domain/recipeTypes';
import { SeasonalPicks } from '../../components/SeasonalPicks';
import { useFirstRunRedirect } from '../../components/useFirstRun';
import { amountAfterUse, describeAmount } from '../../domain/inventory';
import { cookLaterList, missingLabel } from '../../domain/bookmarks';
import { gearLabel, missingGear, needsTag } from '../../domain/equipment';
import { gearCounts, matchesGear } from '../../domain/search';
import { MadeWithPicker } from '../../components/MadeWithPicker';
import { RecipeSearch } from '../../components/RecipeSearch';
import { PaidLock } from '../../components/PaidLock';
import { useFeatureLocked } from '../../sync/usePlan';
import { MoreByCategory } from '../../components/MoreByCategory';
import { useSimpleMeals } from '../../components/useSimpleMeals';
import { Button, useColors, Card, Chip, ExpiryBadge, H2, Input, Muted, Row } from '../../components/ui';
import { TripCard } from '../../components/TripCard';
import { Columns, Grid, LinkCard, Page, Segmented, SectionTitle, useMainColumns, useWide, type PressState } from '../../components/layout';
import { AnnouncementBanner } from '../../components/AnnouncementBanner';
import { joinList, localeTag, t as tr } from '../../i18n';
import { useT } from '../../i18n/LanguageProvider';
import { makeStyles } from '../../components/useTheme';
import { countUse } from '../../sync/featureUse';

const MEAL_OPTS = (): { label: string; value: MealId | undefined }[] => [
  { label: tr('common.breakfast'), value: 'breakfast' },
  { label: tr('common.lunch'), value: 'lunch' },
  { label: tr('common.dinner'), value: 'dinner' },
  { label: tr('common.dessert'), value: 'dessert' },
  { label: tr('tonight.filters.any'), value: undefined },
];
const TIME_OPTS = () => [
  { label: '15 min', value: 15 as number | undefined },
  { label: '30 min', value: 30 },
  { label: '45 min', value: 45 },
  { label: tr('tonight.filters.any'), value: undefined },
];
const ING_OPTS = () => [
  { label: '2', value: 2 as number | undefined },
  { label: '3', value: 3 },
  { label: tr('tonight.filters.any'), value: undefined },
];
const BUY_OPTS = () => [
  { label: tr('tonight.filters.onlyWhatIHave'), value: 0 },
  { label: tr('tonight.filters.buyUpTo', { count: 1 }), value: 1 },
  { label: tr('tonight.filters.buyUpTo', { count: 2 }), value: 2 },
  { label: tr('tonight.filters.buyUpTo', { count: 3 }), value: 3 },
];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export default function Tonight() {
  const { lang } = useT();
  const t = useTonightStyles();
  const C = useColors();
  const db = useSQLiteContext();
  const data = useAppData();
  useFirstRunRedirect(); // a fresh start opens the setup once
  const wide = useWide();
  const cols = useMainColumns(360, 280);
  // planningProfile includes the allergies of whoever you're cooking for.
  const { items, planningProfile: profile, tasteRatings: ratings, allRecipes, bankVersions, appSettings, ready } = data;
  // Links can ask for ideas, e.g. "Get copycat ideas" on a favorite restaurant, and pick
  // the meal (a bakery's ideas open at Dessert).
  const params = useLocalSearchParams<{ ask?: string; buy?: string; meal?: string }>();
  const linkedMeal = MEALS.find((m) => m === params.meal);
  // Breakfast, lunch or dinner: starts on the time of day. Breakfast for dinner is one tap.
  const [filters, setFilters] = useState<Filters>(() => ({ canBuy: Math.min(3, Math.max(0, Number(params.buy) || 0)), meal: linkedMeal ?? mealAt() }));
  // Until you pick a meal yourself (or a link picks it), it follows the clock when you come back to the app.
  const mealPicked = useRef(!!linkedMeal);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' || mealPicked.current) return;
      const now = mealAt();
      setFilters((f) => (f.meal === now ? f : { ...f, meal: now }));
    });
    return () => sub.remove();
  }, []);
  // The owner dashboard counts how often Dessert is picked (a link to it counts too).
  useEffect(() => {
    if (filters.meal === 'dessert') countUse('meal_dessert');
  }, [filters.meal]);
  const [ask, setAsk] = useState(params.ask ?? '');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string>();
  // Which "Get fresh ideas" was pressed: the error shows under that one only.
  const [aiFrom, setAiFrom] = useState<'offer' | 'ask'>('ask');
  const [aiRecipes, setAiRecipes] = useState<Recipe[]>([]);
  const [tryNext, setTryNext] = useState<{ ingredient: string; why: string }[]>([]);
  const [style, setStyle] = useState<Style>(defaultStyle(profile.goal));
  const [listNote, setListNote] = useState<string>();
  const [showAll, setShowAll] = useState<Record<number, boolean>>({});
  const [moreFor, setMoreFor] = useState<number>();
  const [moreError, setMoreError] = useState<string>();
  // AI ideas can be made paid-only by the admin (src/domain/features.ts): then a lock instead.
  const ideasLocked = useFeatureLocked('ai_ideas');
  // "Only recipes I have the gear for": on by default once you've set your kitchen gear.
  const [gearOnly, setGearOnly] = useState(true);
  const gear = profile.gear;
  // "Made with": only recipes that use any of these appliances. Picking one you don't own
  // wins over "Only recipes I have the gear for" (that tool counts as yours here).
  const [madeWith, setMadeWith] = useState<string[]>([]);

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
  // Grams of protein on each card when you're eating for protein.
  const showProtein = proteinFirstOn(profile) || !!filters.types?.includes('high-protein');
  const allSuggestions = useMemo(() => {
    // Bank dishes come in their 20-minute or high-protein version when the filters call for it.
    const ranked = suggest(
      [...aiRecipes, ...withVersions(allRecipes, bankVersions, { ...filters, proteinFirst: profile.proteinFirst })],
      items,
      profile,
      ratings,
      filters,
    );
    return cheapSort ? cheapestFirst(ranked) : ranked;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lang: the reasons are text in the app's language
  }, [aiRecipes, allRecipes, bankVersions, items, profile, ratings, filters, cheapSort, lang]);
  const gearChoices = useMemo(() => gearCounts(allSuggestions.map((sg) => sg.recipe)), [allSuggestions]);
  const byMadeWith = useMemo(
    () => (madeWith.length ? allSuggestions.filter((sg) => matchesGear(sg.recipe, madeWith)) : allSuggestions),
    [allSuggestions, madeWith],
  );
  const suggestions = useMemo(
    () => (gear && gearOnly ? byMadeWith.filter((sg) => missingGear(sg.recipe, [...gear, ...madeWith]).length === 0) : byMadeWith),
    [byMadeWith, gear, gearOnly, madeWith],
  );
  // Picked appliances you haven't marked as yours, while "Only recipes I have the gear for" is on.
  const notOwned = gear && gearOnly ? madeWith.filter((id) => !gear.includes(id)) : [];
  // Few good matches in the recipe bank for what you have: offer AI ideas.
  // The cutoff is set on the admin screen (Taste → Admin).
  const coverage = useMemo(
    () => bankCoverage(suggestions, items, appSettings.aiOfferMinGoodMatches),
    [suggestions, items, appSettings.aiOfferMinGoodMatches],
  );
  // For the Simple meals shortcut: how many 2-4 ingredient dishes you can make now.
  const simpleNow = useSimpleMeals().canMake.length;
  const unlocks = useMemo(
    // The best 3 show; "Show all by category" opens the rest.
    () => (filters.canBuy > 0 ? [] : unlockSuggestions(allRecipes, items, profile).slice(0, 30)),
    [allRecipes, items, profile, filters.canBuy],
  );
  const adjacent = useMemo(
    () => adjacentSuggestions(buildTaste(profile, ratings), items.map((i) => i.name)).slice(0, 2),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lang: the reasons are text in the app's language
    [profile, ratings, items, lang],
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
    if (!ready || !params.ask || askedFor.current === params.ask || !aiConfigured() || ideasLocked) return;
    askedFor.current = params.ask;
    setAsk(params.ask);
    let next = params.buy ? { ...filters, canBuy: Math.min(3, Math.max(0, Number(params.buy) || 0)) } : filters;
    if (linkedMeal) {
      mealPicked.current = true;
      next = { ...next, meal: linkedMeal, types: next.types && typesForMeal(next.types, linkedMeal) };
    }
    setFilters(next);
    getAiIdeas(params.ask, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, params.ask, params.buy, params.meal]);

  /** Nothing came back to show: say why rather than doing nothing. */
  const noIdeas = (blocked: number) => (blocked ? tr('tonight.results.allHadAllergens', { count: blocked }) : tr('tonight.results.noIdeas'));

  async function getAiIdeas(requestOverride?: string, filtersOverride?: Filters, from: 'offer' | 'ask' = 'ask') {
    setAiFrom(from);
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
      if (!res.recipes.length) setAiError(noIdeas(res.blocked));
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
      if (!res.recipes.length) setMoreError(noIdeas(res.blocked));
    } catch (e) {
      setMoreError(e instanceof Error ? e.message : String(e));
    } finally {
      setMoreFor(undefined);
    }
  }

  if (!ready) return <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />;

  const now = new Date();
  const weekday = tr(`common.weekdays.${WEEKDAYS[now.getDay()]}`);
  const subtitle =
    tr('tonight.screen.subtitleDate', {
      weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
      month: now.toLocaleDateString(localeTag(), { month: 'short' }).replace(/\.$/, ''),
      day: now.getDate(),
    }) + (items.length ? tr('tonight.screen.thingsInKitchen', { count: items.length }) : '');

  // ---------- Pieces ----------

  const leftoversCard = leftovers.length > 0 && (
    <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
      <H2>{tr('tonight.screen.leftoversTitle')}</H2>
      {leftovers.map((i) => (
        <Row key={i.id} style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>
            {i.name.replace(/^leftover /, '')} · {tr('tonight.screen.leftoverServings', { amount: describeAmount(i), count: i.count })}
          </Text>
          <Row>
            <Chip
              label={tr('tonight.screen.ateOne')}
              onPress={async () => {
                await applyChanges(db, [amountAfterUse(i, 'all')]);
                await data.refresh();
              }}
            />
            {/* A bake about to go: cookies and muffins freeze for 3 months (not cream pies). */}
            {suggestFreezingBake(i, profile.expiryWarnDays) && (
              <Pressable
                accessibilityRole="button"
                onPress={async () => {
                  await freezeItem(db, i);
                  await data.refresh();
                }}
              >
                <Text style={{ color: C.primary, fontWeight: '600' }}>{tr('tonight.screen.freezeIt')}</Text>
              </Pressable>
            )}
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
      <H2>{tr('tonight.screen.cookLaterTitle')}</H2>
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
          <Text style={{ color: C.primary, fontWeight: '600' }}>{tr('tonight.screen.seeAllCount', { count: cookLater.length })}</Text>
        </Pressable>
      )}
    </Card>
  );

  const expiringCard = expiring.length > 0 && (
    <Card style={{ backgroundColor: C.warnSoft, borderColor: C.warnBorder }}>
      <H2>{tr('tonight.screen.expiringTitle')}</H2>
      {expiring.map((i) => (
        <Row key={i.id} style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>{i.name}</Text>
          <Row>
            {/* Bakes freeze from the counter too (cookies, muffins), but not cream pies or custards. */}
            {(suggestFreezingBake(i, profile.expiryWarnDays) ?? shouldSuggestFreezing(i.category, i.location, i.expiresAt, profile.expiryWarnDays)) && (
              <Pressable
                onPress={async () => {
                  await freezeItem(db, i);
                  await data.refresh();
                }}
              >
                <Text style={{ color: C.primary, fontWeight: '600' }}>{tr('tonight.screen.freezeIt')}</Text>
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
      <Segmented
        label={tr('tonight.filters.meal')}
        options={MEAL_OPTS()}
        value={filters.meal}
        onChange={(meal) => {
          mealPicked.current = true;
          // Cookies don't belong at dinner, or soup at dessert: drop the chips the new meal hides.
          setFilters({ ...filters, meal, types: filters.types && typesForMeal(filters.types, meal) });
        }}
      />
      <Segmented label={tr('tonight.filters.time')} options={TIME_OPTS()} value={filters.maxMinutes} onChange={(v) => setFilters({ ...filters, maxMinutes: v })} />
      <Segmented
        label={tr('tonight.filters.ingredients')}
        options={ING_OPTS()}
        value={filters.maxIngredients}
        onChange={(v) => setFilters({ ...filters, maxIngredients: v })}
      />
      <Segmented label={tr('tonight.filters.shopping')} options={BUY_OPTS()} value={filters.canBuy} onChange={(v) => setFilters({ ...filters, canBuy: v })} />
      <View style={{ width: '100%' }}>
        <RecipeTypePicker value={filters.types ?? []} onChange={(types) => setFilters({ ...filters, types })} meal={filters.meal} hideMeals />
      </View>
      <View style={{ width: '100%' }}>
        <MadeWithPicker
          value={madeWith}
          onChange={setMadeWith}
          counts={gearChoices}
          emptyNote={tr('tonight.madeWith.noneTonight')}
          browseAll
          note={
            notOwned.length
              ? tr('tonight.madeWith.overridesGear', { tools: joinList(notOwned.map(gearLabel)), filter: tr('tonight.filters.gearOnly') })
              : undefined
          }
        />
      </View>
      {gear && (
        <Row>
          <Chip label={gearOnly ? `✓ ${tr('tonight.filters.gearOnly')}` : tr('tonight.filters.gearOnly')} active={gearOnly} onPress={() => setGearOnly(!gearOnly)} />
        </Row>
      )}
      {budgetOn && (
        <Row>
          <Chip label={tr('tonight.filters.cheapEats')} active={cheapEats} onPress={() => setCheapEats(!cheapEats)} />
          <Muted>{cheapEats ? tr('tonight.filters.cheapestFirst') : tr('tonight.filters.budgetMode')}</Muted>
        </Row>
      )}
      {proteinFirstOn(profile) && <Muted>{tr('tonight.filters.proteinFirst')}</Muted>}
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
    n === 0 ? tr('tonight.results.readyNow') : tr('tonight.results.buyThings', { count: n });
  const suggestionsBlock =
    items.length === 0 ? null : (
      <View style={{ gap: 12 }}>
        <SectionTitle right={suggestions.length ? <Muted>{tr('tonight.results.ideas', { count: suggestions.length })}</Muted> : undefined}>
          {suggestions.length ? tr('tonight.results.youCanMake') : tr('tonight.results.noMatches')}
        </SectionTitle>
        {byMadeWith.length > suggestions.length && (
          <Muted>
            {tr('tonight.results.hiddenByGear', { count: byMadeWith.length - suggestions.length, filter: tr('tonight.filters.gearOnly') })}
          </Muted>
        )}
        {suggestions.length === 0 && filters.canBuy === 0 && (
          <Muted>
            {filters.types?.length || madeWith.length ? tr('tonight.results.tryLoosenTypes') : tr('tonight.results.tryLoosen')}
          </Muted>
        )}
        {coverage.offerAi && aiConfigured() && aiRecipes.length === 0 && (
          <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
            <Text style={{ color: C.text }}>
              {coverage.good === 0
                ? tr('tonight.results.noGreatMatches')
                : tr('tonight.results.fewGreatMatches', { count: coverage.good })}{' '}
              {tr('tonight.results.wantFreshIdeas')}
            </Text>
            {ideasLocked ? (
              <PaidLock feature="ai_ideas" />
            ) : (
              <Button
                label={aiLoading ? tr('tonight.results.thinking') : `✨ ${tr('tonight.results.getFreshIdeas')}`}
                onPress={() => getAiIdeas(undefined, undefined, 'offer')}
                disabled={aiLoading}
              />
            )}
            {aiError && aiFrom === 'offer' && <Text style={{ color: C.danger }}>{aiError}</Text>}
          </Card>
        )}
        {groups.map(({ n, list }) => {
          if (filters.canBuy === 0) {
            const shown = showAll[0] ? list : list.slice(0, perGroup);
            return (
              <View key={n} style={{ gap: 12 }}>
                <Grid columns={cols}>
                  {shown.map((sg) => (
                    <SuggestionCard key={sg.recipe.id} sg={sg} bookmarked={isBookmarked(sg.recipe)} gear={gear} showCost={budgetOn} showProtein={showProtein} />
                  ))}
                </Grid>
                {list.length > shown.length && (
                  <Button label={tr('tonight.results.showAll', { count: list.length })} kind="secondary" onPress={() => setShowAll({ ...showAll, 0: true })} />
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
                    ? tr('tonight.results.nothingWithWhatYouHave')
                    : tr('tonight.results.noneNeedExactly', { count: n })}
                </Muted>
              )}
              {shown.length > 0 && (
                <Grid columns={cols}>
                  {shown.map((sg) => (
                    <SuggestionCard key={sg.recipe.id} sg={sg} bookmarked={isBookmarked(sg.recipe)} gear={gear} showCost={budgetOn} showProtein={showProtein} />
                  ))}
                </Grid>
              )}
              <Row>
                {list.length > shown.length && (
                  <Chip label={tr('tonight.results.showAll', { count: list.length })} onPress={() => setShowAll({ ...showAll, [n]: true })} />
                )}
                {thin && aiConfigured() && !ideasLocked && (
                  <Chip
                    label={moreFor === n ? tr('tonight.results.thinking') : tr('tonight.results.findIdeasNeeding', { count: n })}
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
      <H2>{tr('tonight.empty.title')}</H2>
      <Muted>{tr('tonight.empty.body')}</Muted>
      <Row>
        <Button label={tr('tonight.empty.addFood')} onPress={() => router.push('/fridge')} />
        {wide && <Button label={tr('tonight.empty.scanReceipt')} kind="secondary" onPress={() => router.push('/scan')} />}
      </Row>
    </Card>
  );

  const aiCard = aiConfigured() && (
    <Card>
      <H2>{tr('tonight.ask.title')}</H2>
      {ideasLocked ? (
        <PaidLock feature="ai_ideas" />
      ) : (
        <>
          <Segmented
            options={[
              { label: tr('tonight.ask.lighter'), value: 'lighter' as Style },
              { label: tr('tonight.ask.classic'), value: 'classic' as Style },
              { label: tr('tonight.ask.hearty'), value: 'hearty' as Style },
            ]}
            value={style}
            onChange={setStyle}
          />
          <Input value={ask} onChangeText={setAsk} placeholder={tr('tonight.ask.placeholder')} returnKeyType="go" onSubmitEditing={() => getAiIdeas()} />
          <Button label={aiLoading ? tr('tonight.results.thinking') : tr('tonight.results.getFreshIdeas')} onPress={() => getAiIdeas()} disabled={aiLoading} />
        </>
      )}
      {aiError && aiFrom === 'ask' && <Text style={{ color: C.danger }}>{aiError}</Text>}
    </Card>
  );

  const unlocksCard = unlocks.length > 0 && (
    <Card>
      <H2>{tr('tonight.unlocks.title')}</H2>
      <MoreByCategory
        items={unlocks}
        nameOf={(u) => u.ingredient}
        initial={3}
        renderRow={(u) => (
          <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <Text style={{ fontSize: 14, color: C.text, flex: 1 }}>
              <Text style={{ fontWeight: '600' }}>{u.ingredient}</Text> {tr('tonight.unlocks.unlocks', { count: u.unlocks.length })}:{' '}
              {u.unlocks.slice(0, 3).join(', ')}
            </Text>
            <Chip
              label={tr('tonight.unlocks.addToList')}
              onPress={async () => {
                const n = await addToShopping(db, [{ name: u.ingredient, reason: tr('tonight.unlocks.listReason', { count: u.unlocks.length }) }]);
                setListNote(n ? tr('tonight.unlocks.added', { item: u.ingredient }) : tr('tonight.unlocks.alreadyOnList', { item: u.ingredient }));
                await data.refresh();
              }}
            />
          </Row>
        )}
      />
      {listNote && <Text style={{ color: C.primary }}>{listNote}</Text>}
    </Card>
  );

  const likeCard = (adjacent.length > 0 || tryNext.length > 0) && (
    <Card>
      <H2>{tr('tonight.like.title')}</H2>
      {adjacent.map((a) => (
        <Text key={a.name} style={{ fontSize: 14, color: C.text }}>
          <Text style={{ fontWeight: '600' }}>{a.name}</Text>
          {tr('tonight.like.sinceYouLike', { because: a.because, why: a.why })}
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
      <LinkCard
        href="/simple-meals"
        title={tr('library.simpleMealsScreen.title')}
        body={simpleNow ? tr('library.simpleMealsScreen.linkBodyNow', { count: simpleNow }) : tr('library.simpleMealsScreen.linkBody')}
      />
      <LinkCard href="/plan" title={tr('tonight.shortcuts.planTitle')} body={tr('tonight.shortcuts.planBody')} />
      <LinkCard href="/meal-prep" title={tr('tonight.shortcuts.prepTitle')} body={tr('tonight.shortcuts.prepBody')} />
      <LinkCard href="/trip" title={tr('trip.linkTitle')} body={tr('trip.linkBody')} />
      <LinkCard
        href="/store-meals"
        title={tr('tonight.shortcuts.storeTitle')}
        body={
          profile.myStores.length
            ? tr('tonight.shortcuts.storeBodyMine', { stores: listStores(profile.myStores) })
            : tr('tonight.shortcuts.storeBody')
        }
      />
      <LinkCard
        href="/import"
        title={tr('tonight.shortcuts.sitesTitle')}
        body={profile.favoriteSites.length ? tr('tonight.shortcuts.sitesBodyMine', { sites: profile.favoriteSites.slice(0, 2).join(', ') }) : tr('tonight.shortcuts.sitesBody')}
      />
      <LinkCard
        href="/videos"
        title={tr('tonight.shortcuts.videosTitle')}
        body={
          profile.favoriteCreators.length
            ? tr('tonight.shortcuts.videosBodyMine', { creators: profile.favoriteCreators.slice(0, 2).map((c) => c.name).join(', ') })
            : tr('tonight.shortcuts.videosBody')
        }
      />
      {/* Only once Drinks is turned on in Taste & settings. */}
      {data.drinksSetting !== 'off' && (
        <LinkCard
          href="/drinks"
          title={tr('drinks.shortcutTitle')}
          body={data.drinksSetting === 'all' ? tr('drinks.shortcutBodyAll') : tr('drinks.shortcutBody')}
        />
      )}
    </View>
  );

  const stats = (
    <>
      {data.today.meals > 0 && (
        <Muted>
          {profile.proteinTarget
            ? tr('tonight.stats.todayTarget', { kcal: data.today.kcal, protein: data.today.protein, target: profile.proteinTarget, count: data.today.meals })
            : tr('tonight.stats.today', { kcal: data.today.kcal, protein: data.today.protein, count: data.today.meals })}
        </Muted>
      )}
      {data.stats.used + data.stats.tossed > 0 && (
        <Muted>
          {tr('tonight.stats.usedBeforeBad', { used: data.stats.used, total: data.stats.used + data.stats.tossed })}
        </Muted>
      )}
      {data.stats.used + data.stats.tossed > 0 && (
        <Pressable onPress={() => router.push('/report')} accessibilityRole="link">
          <Text style={{ color: C.primary, fontWeight: '600' }}>{tr('tonight.stats.foodReport')}</Text>
        </Pressable>
      )}
    </>
  );

  // "Search recipes": every recipe, not just what you can make tonight (components/RecipeSearch).
  const searchCard = (
    <Card>
      <H2>{tr('library.search.title')}</H2>
      <RecipeSearch testID="tonight-search" />
    </Card>
  );

  // ---------- Layout ----------

  if (!wide) {
    return (
      <Page>
        <AnnouncementBanner />
        <TonightCook />
        <PlanReminderCard />
        <TripCard />
        {leftoversCard}
        <LeftoverRemixCard />
        {expiringCard}
        <SweetRescueCard meal={filters.meal} />
        {cookLaterCard}
        {emptyKitchen}
        {searchCard}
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
    <Page title={tr('common.tonight')} subtitle={subtitle}>
      <AnnouncementBanner />
      <Columns
        main={
          <>
            <TonightCook />
            {emptyKitchen}
            {searchCard}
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
            <TripCard />
            {leftoversCard}
            <LeftoverRemixCard />
            {expiringCard}
            <SweetRescueCard meal={filters.meal} />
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

function SuggestionCard({
  sg,
  bookmarked,
  gear,
  showCost,
  showProtein,
}: {
  sg: Suggestion;
  bookmarked?: boolean;
  gear?: string[];
  showCost?: boolean;
  /** Protein first is on, or "High protein" is picked: show the grams a serving. */
  showProtein?: boolean;
}) {
  useT(); // re-render when the language changes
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
          {bookmarked && <Tag label={tr('tonight.tags.wantToCook')} />}
          {r.kind === 'assembly' && <Tag label={tr('tonight.tags.noRecipeNeeded')} />}
          {r.source === 'ai' && <Tag label={tr('tonight.tags.newIdea')} />}
          {r.source === 'user' && <Tag label={tr('tonight.tags.yourRecipe')} />}
          {r.copycat && <Tag label={tr('tonight.tags.copycat', { restaurant: r.copycat.restaurant })} />}
          {r.store && <Tag label={tr('tonight.tags.storeMeal', { store: storeName(r.store) })} />}
          {recipeSourceLabel(r) && <Tag label={recipeSourceLabel(r)!} />}
          {showProtein && <Tag label={proteinLabel(r)} />}
          {needs && <Tag label={needs} warn />}
        </Row>
        {cost ? <Text style={{ color: C.primary, fontSize: 13 }}>{tr('tonight.tags.costEst', { cost })}</Text> : null}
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
