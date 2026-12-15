// Recipe detail: bookmark ("want to cook"), like, add to your collections, lighter / classic / hearty /
// high-protein versions, what you have vs need, steps, "I made this" (updates My Food + saves
// leftovers), and star rating. Your own recipes and ideas can be edited, filled
// in by the AI, or deleted. Missing ingredients offer swaps from food you have,
// protein powder links to its options on Amazon, and "Start cooking" opens cook
// mode (src/app/cook/[id].tsx).
//
// A drink's id opens the drink page instead (src/components/DrinkDetail.tsx), or,
// when Drinks is set to hide it, a note saying why.

import { useCallback, useMemo, useState } from 'react';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { amountFor } from '../../data/amounts';
import { useSQLiteContext } from '../../db/context';
import { useAppData } from '../../state';
import { findItemFor } from '../../domain/inventory';
import { cookingChanges } from '../../domain/remix';
import { isStaple } from '../../domain/matcher';
import { isInSeasonIngredient } from '../../domain/seasonal';
import { hasStyles, makeVariant, parseVariantId } from '../../domain/variants';
import { videoLink, webLink } from '../../domain/recipeCheck';
import { defaultStyle } from '../../domain/nutrition';
import { siteName } from '../../domain/recipeImport';
import { versionLinks } from '../../domain/bankVersions';
import { worthHighProtein } from '../../domain/proteinVersion';
import { offerAiHighProtein } from '../../domain/proteinRewrite';
import { recipeMatchesTypes } from '../../domain/recipeFacts';
import { shoppingFor } from '../../domain/storeMeals';
import { storeName, storeProducts } from '../../data/storeMeals';
import type { Recipe, Style } from '../../domain/types';
import { PLATFORM_NAME } from '../../domain/social';
import { hasPublicPage } from '../../domain/shareLink';
import * as repo from '../../db/repo';
import { Button, useColors, Card, Chip, H1, H2, Muted, Row } from '../../components/ui';
import { Columns, Page, Segmented, useWide } from '../../components/layout';
import { BatchStepper, ServingsStepper } from '../../components/BatchStepper';
import { CookingForNote } from '../../components/CookingForNote';
import { batchesFor } from '../../domain/household';
import { LeftoverIdeas } from '../../components/LeftoverRemix';
import { ingredientParts } from '../../domain/scale';
import { isSimpleMeal, simpleBucket } from '../../domain/simpleMeals';
import { simpleCountLabel } from '../../components/useSimpleMeals';
import { displayAmount, displayStep, servingsFactor, unitSystemFor } from '../../domain/units';
import { halfEggs, panNotes, panPlan, weighsIn } from '../../domain/pans';
import { isBaking, isDessert } from '../../domain/recipeTypes';
import { bakeKeeping, DOUGH_FREEZER_DAYS, freezesAsDough, stored } from '../../domain/bakeKeeping';
import { keepLine, keepTimeText } from '../../components/keepText';
import { countUse } from '../../sync/featureUse';
import { isIdea, minutesLabel } from '../../domain/userRecipe';
import { aiConfigured } from '../../ai/client';
import { confirm } from '../../components/confirm';
import { RecipeCost } from '../../components/RecipeCost';
import { applySwaps, decodeSwaps, encodeSwaps, haveLabel, swapFoods, swapOptions, type ChosenSwaps, type Swap } from '../../domain/swaps';
import { takeMade } from '../../lib/cookSession';
import { recipeShareSubject } from '../../lib/shareRecipe';
import { ShareMenu } from '../../components/ShareMenu';
import { track } from '../../lib/analytics';
import { RecipeNotFound } from '../../components/RecipeNotFound';
import { GearLinks } from '../../components/GearLinks';
import { DrinkDetail, DrinkHidden } from '../../components/DrinkDetail';
import { ProteinPowderLink } from '../../components/ProteinPowderLink';
import { isProteinPowder } from '../../domain/affiliate';
import { AiHighProtein } from '../../components/AiHighProtein';
import { AddToCollectionChip, AddToCollectionPanel } from '../../components/MyCollections';
import { BabyNote } from '../../components/BabyNote';
import { PaidLock } from '../../components/PaidLock';
import { useFeatureLocked } from '../../sync/usePlan';
import { useT } from '../../i18n/LanguageProvider';
import { joinList, type TKey } from '../../i18n';
import { allergenIngredients } from '../../domain/taste';

/** Versions, in order; labels are under plan.recipe.styles. High protein is a chip beside them. */
const STYLES: Style[] = ['lighter', 'classic', 'hearty'];

export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useAppData();
  const drink = data.findDrink(id);
  if (drink) return <DrinkDetail key={drink.id} recipe={drink} />;
  const hidden = data.hiddenDrink(id);
  if (hidden) return <DrinkHidden reason={hidden} />;
  return <FoodRecipeScreen />;
}

function FoodRecipeScreen() {
  const { t } = useT();
  const C = useColors();
  const { id, batch, servings: servingsParam, swaps, leftover } = useLocalSearchParams<{
    id: string;
    batch?: string;
    servings?: string;
    swaps?: string;
    leftover?: string;
  }>();
  const db = useSQLiteContext();
  const data = useAppData();
  const wide = useWide();
  const parsed = parseVariantId(id);
  const base = data.findRecipe(parsed.baseId);
  // A bank dish and its ready-made 20-minute / high-protein versions share one rating.
  const dishId = base?.variantOf ?? parsed.baseId;
  // An explicit version in the link wins; otherwise Protein first or your goal picks the default (below).
  const [picked, setStyle] = useState<Style | undefined>(parsed.style !== 'classic' ? parsed.style : undefined);
  const existing = data.ratings.find((r) => r.recipeId === dishId)?.stars ?? 0;
  const [stars, setStars] = useState(existing);
  const [step, setStep] = useState<'idle' | 'confirm' | 'leftovers' | 'done'>('idle');
  const [note, setNote] = useState<string>();
  // A bake's leftovers: kept where they keep, or frozen; and cookie dough frozen for later.
  const [freezeLeft, setFreezeLeft] = useState(false);
  const [dough, setDough] = useState(0);
  const [shareOpen, setShareOpen] = useState(false);
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  // Servings to cook. The batch stepper sets whole batches (2x, 3x... meal prep links arrive with one set);
  // the servings stepper any number. Amounts are scaled for display only (domain/units).
  const [wanted, setWanted] = useState(() => {
    const own = Math.round(Number(servingsParam));
    if (own >= 1) return Math.min(48, own);
    const n = Math.min(12, Math.max(1, Number(batch) || batchesFor(base?.servings, data.planningProfile.cookingForServings)));
    return Math.max(1, Math.round((base?.servings ?? 2) * n));
  });
  const batches = servingsFactor(wanted, base?.servings);
  const units = unitSystemFor(data.profile.units);
  // Swaps you picked for missing ingredients, for this visit only.
  const [swapParam, setSwapParam] = useState(swaps ?? '');

  const variants = useMemo(() => {
    if (!base) return null;
    const a = data.planningProfile.allergies;
    const have = (n: string) => isStaple(n, data.profile.staples) || !!findItemFor(data.items, n);
    return {
      lighter: makeVariant(base, 'lighter', a, have),
      classic: makeVariant(base, 'classic', a, have),
      hearty: makeVariant(base, 'hearty', a, have),
      'high-protein': makeVariant(base, 'high-protein', a, have, data.profile.dislikes),
    };
  }, [base, data.planningProfile.allergies, data.profile.staples, data.profile.dislikes, data.items]);

  const { findRecipe, bankVersions } = data;
  const links = useMemo(() => versionLinks(findRecipe(dishId), bankVersions.get(dishId)), [findRecipe, bankVersions, dishId]);
  // The rule-based high-protein version, unless the bank wrote one (its chip is above) or it adds too little.
  const curatedHp = !!bankVersions.get(dishId)?.highProtein || base?.variant === 'high-protein';
  const offerHp = !!variants && !curatedHp && worthHighProtein(variants.classic.macros, variants['high-protein'].macros);
  const usual = (): Style =>
    data.profile.proteinFirst && offerHp && base && !recipeMatchesTypes(base, ['high-protein']) ? 'high-protein' : defaultStyle(data.profile.goal);
  const style: Style = picked && (picked !== 'high-protein' || offerHp) ? picked : usual();
  // The AI's own high-protein rewrite (paid by default): for dishes under the protein bar.
  const offerAiHp = !!base && aiConfigured() && offerAiHighProtein(base, curatedHp);
  const writeLocked = useFeatureLocked('ai_recipe');

  const shown = variants?.[style];
  const recipe = shown?.recipe;
  const chosen = useMemo<ChosenSwaps>(
    () => (recipe ? decodeSwaps(swapParam, recipe, { allergies: data.planningProfile.allergies, dislikes: data.profile.dislikes }) : {}),
    [recipe, swapParam, data.planningProfile.allergies, data.profile.dislikes],
  );
  // The recipe as you'll cook it: swapped ingredients become the swap's foods.
  const cooking = useMemo(() => (recipe ? applySwaps(recipe, chosen) : undefined), [recipe, chosen]);
  const changes = useMemo(
    // A leftover remix uses up the leftover (domain/remix.ts); otherwise the same as changesForCooking.
    () => (cooking ? cookingChanges(data.items, cooking, data.profile.staples, data.allRecipes, new Date(), batches, leftover) : []),
    [cooking, data.items, data.profile.staples, data.allRecipes, batches, leftover],
  );

  // Cook mode's "I made this" comes back here and opens the same flow.
  useFocusEffect(
    useCallback(() => {
      if (takeMade(id)) setStep('confirm');
    }, [id]),
  );

  if (!base || !recipe || !variants || !shown) {
    return <RecipeNotFound id={parsed.baseId} />;
  }

  const haveFood = (n: string) => isStaple(n, data.profile.staples) || !!findItemFor(data.items, n);
  const missing = recipe.ingredients.filter((i) => !i.optional && !chosen[i.name] && !haveFood(i.name));
  // 🍃 next to in-season produce (src/domain/seasonal.ts).
  const today = new Date();
  const swapCtx = { have: haveFood, allergies: data.planningProfile.allergies, dislikes: data.profile.dislikes };
  const pickSwap = (name: string, sw: Swap | undefined) => {
    const next = { ...chosen };
    if (sw) next[name] = sw;
    else delete next[name];
    setSwapParam(encodeSwaps(next));
  };
  const startCooking = () =>
    router.push({ pathname: '/cook/[id]', params: { id, style, servings: String(wanted), swaps: encodeSwaps(chosen) } });

  async function cooked() {
    if (!base || !recipe) return;
    if (base.source === 'ai') await repo.saveRecipe(db, base);
    await repo.applyChanges(db, changes);
    await repo.logCook(db, recipe, shown?.macros);
    // Counts only, for the owner dashboard: what share of cooking is desserts and bakes.
    countUse('cooked');
    if (isDessert(recipe) || isBaking(recipe)) countUse('cooked_dessert');
    await data.refresh();
    setStep(recipe.kind === 'assembly' ? 'done' : 'leftovers');
  }

  /** "5 days", "3 months". */
  async function saveLeftovers(n: number) {
    if (!recipe) return;
    await repo.addLeftovers(db, recipe, n, { freeze: freezeLeft });
    await data.refresh();
    setStep('done');
    if (n <= 0) return;
    const keeping = bakeKeeping(recipe);
    if (!keeping) return setNote(t('plan.recipe.leftoversSaved', { count: n }));
    const kept = stored(keeping, freezeLeft);
    setNote(t('plan.keep.saved', { count: n, time: keepTimeText(kept.days), where: t(`plan.keep.where.${kept.where}` as const) }));
  }

  async function saveDough(n: number) {
    if (!recipe) return;
    await repo.addFrozenDough(db, recipe, n, t('plan.keep.doughNote'));
    await data.refresh();
    setDough(n);
  }

  async function rate(n: number) {
    if (!base || !recipe) return;
    setStars(n);
    if (base.source === 'ai') await repo.saveRecipe(db, base);
    // Rate under the base id, with the chosen style's tags, so the app learns
    // both "you like this dish" and "you like lighter versions".
    await repo.rateRecipe(db, { ...recipe, id: dishId }, n);
    await data.refresh();
  }

  const mark = data.markOf(base.id);
  const mine = base.source === 'user';
  const idea = isIdea(base);

  async function setMark(patch: { bookmarked?: boolean; liked?: boolean }) {
    if (!base || !recipe) return;
    if (base.source === 'ai') await repo.saveRecipe(db, base);
    // Like ratings: stored under the base id with the shown version's tags.
    await repo.setMark(db, { ...recipe, id: base.id }, patch);
    await data.refresh();
  }

  async function remove() {
    if (!base) return;
    if (!(await confirm(t('plan.recipe.deleteTitle'), t('plan.recipe.deleteBody', { title: base.title }), t('common.delete')))) return;
    await repo.deleteRecipe(db, base.id);
    await data.refresh();
    router.replace('/recipes');
  }

  async function addMissing() {
    if (!recipe || !base) return;
    // Store meals list products by their shelf name, under the store.
    const n = await repo.addToShopping(db, shoppingFor({ ...recipe, title: base.title, store: base.store }, missing));
    setNote(
      n
        ? base.store
          ? t('plan.shopping.addedUnder', { count: n, store: storeName(base.store) })
          : t('plan.shopping.added', { count: n })
        : t('plan.shopping.already'),
    );
    await data.refresh();
  }

  async function addAddOn(a: { name: string; product?: string }) {
    if (!base) return;
    const n = await repo.addToShopping(db, [{ name: (a.product ?? a.name).toLowerCase(), reason: t('plan.recipe.forDish', { title: base.title }), store: base.store }]);
    setNote(n ? t('plan.shopping.addedOne', { name: a.product ?? a.name }) : t('plan.shopping.already'));
    await data.refresh();
  }

  const baseServings = recipe.servings ?? 2;
  const servings = wanted;
  const foods = recipe.ingredients.map((i) => i.name);
  // A bake at another size: which pan, how the time changes, half an egg (domain/pans).
  const amountOf = (i: { name: string; amount?: string }) => i.amount ?? amountFor(base.id, i.name, baseServings);
  // Bake by weight (your setting): grams for flour, sugar, butter... in bakes, with a switch right here.
  const bake = isBaking(recipe) || isDessert(recipe);
  const keeping = bakeKeeping(recipe);
  const weigh = weighsIn(recipe, data.profile.bakeByWeight);
  const eggOpts = { halfEggs: halfEggs(recipe), weigh };
  async function toggleWeigh() {
    await repo.saveProfile(db, { ...(await repo.getProfile(db)), bakeByWeight: !data.profile.bakeByWeight });
    await data.refresh();
  }
  const pans = panNotes(recipe, batches, units, amountOf);
  const bigger = batches > 1 && !panPlan(recipe, batches) ? ` ${t('plan.recipe.biggerBatch')}` : '';
  // Only a web link opens: a recipe can come from a household member.
  const sourceLink = webLink(base.sourceUrl);
  // Opened from a saved list, a link or Back: say which ingredients hold an allergen for
  // whoever you're cooking for. A swap you pick that takes it out clears it.
  const withAllergens = allergenIngredients(recipe, data.planningProfile.allergies);

  return (
    <Page maxWidth={1100}>
      {wide && (
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))} accessibilityRole="link">
          <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.recipe.back')}</Text>
        </Pressable>
      )}
      <Stack.Screen options={{ title: mine && idea ? t('plan.recipe.titleIdea') : recipe.kind === 'assembly' ? t('plan.recipe.titleQuick') : t('plan.recipe.titleRecipe') }} />
      <H1>{base.title}</H1>
      <Muted>
        {[
          minutesLabel(recipe),
          t('common.servings', { count: servings }),
          recipe.cuisine,
          mine ? (idea ? t('plan.recipe.yourIdea') : t('plan.recipe.yourRecipe')) : recipe.kind === 'assembly' ? t('plan.recipe.noRecipeNeeded') : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </Muted>
      {withAllergens.length > 0 && (
        <Text style={{ color: C.danger, fontWeight: '600' }}>{t('plan.recipe.allergens', { items: joinList(withAllergens) })}</Text>
      )}
      <RecipeCost recipe={recipe} servings={servings} />
      <CookingForNote recipe={recipe} servings={servings} />
      {links.length > 0 && (
        <Row>
          {links.map((v) => (
            <Chip
              key={v.id}
              label={v.label}
              active={v.id === base.id}
              onPress={() => v.id !== base.id && router.replace({ pathname: '/recipe/[id]', params: { id: v.id } })}
            />
          ))}
        </Row>
      )}
      <Row>
        <Chip
          label={mark?.bookmarked ? t('plan.recipe.bookmarked') : t('plan.recipe.bookmark')}
          active={!!mark?.bookmarked}
          onPress={() => setMark({ bookmarked: !mark?.bookmarked })}
        />
        <Chip label={mark?.liked ? t('plan.recipe.liked') : t('plan.recipe.like')} active={!!mark?.liked} onPress={() => setMark({ liked: !mark?.liked })} />
        <AddToCollectionChip recipe={base} open={collectionsOpen} onPress={() => setCollectionsOpen((o) => !o)} />
        {mine && <Chip label={t('common.edit')} onPress={() => router.push({ pathname: '/new-recipe', params: { id: base.id } })} />}
        {mine && <Chip label={t('common.delete')} onPress={remove} />}
        <Chip label={t('plan.recipe.share')} onPress={() => setShareOpen(true)} />
      </Row>
      {collectionsOpen && <AddToCollectionPanel recipe={base} />}
      {shareOpen && (
        <ShareMenu
          open
          onClose={() => setShareOpen(false)}
          heading={t('account.shareMenu.recipeTitle')}
          subject={recipeShareSubject(base, (n) => amountFor(base.id, n, baseServings))}
          // Built-in recipes go as text too, but with a link that opens them in the app.
          footnote={hasPublicPage(base) || base.source === 'builtin' ? undefined : t('account.shareMenu.textNote')}
          onShared={(how) => track('recipe_shared', { recipe_id: base.id, how })}
        />
      )}
      {(mark?.bookmarked || mark?.liked) && (
        <Muted>
          {mark.bookmarked && mark.liked
            ? t('plan.recipe.markBoth')
            : mark.bookmarked
              ? t('plan.recipe.markSaved')
              : t('plan.recipe.markLiked')}
        </Muted>
      )}
      {base.notes && <Text style={{ color: C.text }}>📝 {base.notes}</Text>}
      {base.why && <Text style={{ fontStyle: 'italic', color: C.text }}>{base.why}</Text>}
      {/* Only links that go where they say: a recipe can come from a household member. */}
      {base.video && videoLink(base.video.platform, base.video.url) && <VideoLink video={base.video} />}
      {sourceLink && sourceLink !== base.video?.url && (
        <Pressable onPress={() => Linking.openURL(sourceLink)}>
          <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.recipe.fullRecipeOn', { site: siteName(sourceLink) })}</Text>
        </Pressable>
      )}
      {base.copycat && (
        <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
          <Text style={{ color: C.text }}>
            {t('plan.recipe.copycat', { restaurant: base.copycat.restaurant, dish: base.copycat.dish, savings: base.copycat.savingsPerServing })}
          </Text>
        </Card>
      )}

      {base.store && (
        <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
          <Text style={{ color: C.text }}>
            {t('plan.recipe.storeMeal', { store: storeName(base.store), count: storeProducts(base).length })}
          </Text>
          <Pressable onPress={() => router.push({ pathname: '/store-meals', params: { store: base.store } })} accessibilityRole="link">
            <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.recipe.moreStore', { store: storeName(base.store) })}</Text>
          </Pressable>
        </Card>
      )}

      <Columns
        sideFirst
        sideWidth={380}
        side={
          <>
            {recipe.ingredients.length > 0 && !(mine && idea) && (
              <Card>
                {/* Desserts and bakes come as they are: no lighter, hearty or high-protein rules (domain/variants hasStyles). */}
                {hasStyles(base) ? (
                  <Segmented
                    label={t('plan.recipe.versionLabel')}
                    options={STYLES.map((st) => ({ label: `${t(`plan.recipe.styles.${st}` as TKey)} ≈${variants[st].kcal}`, value: st }))}
                    value={style}
                    onChange={setStyle}
                  />
                ) : (
                  <H2>{t('plan.recipe.nutritionTitle')}</H2>
                )}
                {offerHp && (
                  <Row>
                    <Chip
                      label={t('plan.versions.highProteinChipGrams', { grams: variants['high-protein'].macros.protein })}
                      active={style === 'high-protein'}
                      onPress={() => setStyle(style === 'high-protein' ? defaultStyle(data.profile.goal) : 'high-protein')}
                    />
                  </Row>
                )}
                <Text style={{ color: C.text, fontSize: 14 }}>
                  {t('plan.recipe.perServing', {
                    kcal: shown.macros.kcal,
                    protein: shown.macros.protein,
                    carbs: shown.macros.carbs,
                    fat: shown.macros.fat,
                  })}
                </Text>
                <Muted>
                  {base.nutrition
                    ? style === 'classic' || !hasStyles(base)
                      ? t('plan.recipe.workedOut')
                      : t('plan.recipe.workedOutAdjusted')
                    : t('plan.recipe.roughEstimates')}
                </Muted>
                {shown.changes.map((c) => (
                  <Text key={c} style={{ color: C.text, fontSize: 14 }}>
                    • {c}
                  </Text>
                ))}
                {offerAiHp && <AiHighProtein recipe={base} />}
              </Card>
            )}

            <Card>
              <H2>{t('plan.recipe.ingredients')}</H2>
              {isSimpleMeal(recipe) && (
                <Pressable
                  onPress={() => router.push({ pathname: '/simple-meals', params: { count: String(simpleBucket(recipe)) } })}
                  accessibilityRole="link"
                >
                  <Muted>
                    {simpleCountLabel(recipe)} · <Text style={{ color: C.primary }}>{t('plan.recipe.moreSimple')}</Text>
                  </Muted>
                </Pressable>
              )}
              {recipe.ingredients.length === 0 && (
                <Muted>{mine ? t('plan.recipe.noIngredientsMine') : t('plan.recipe.noIngredients')}</Muted>
              )}
              {recipe.ingredients.length > 0 && (
                <Row style={{ gap: 16 }}>
                  <BatchStepper value={batches} onChange={(n) => setWanted(Math.round(baseServings * n))} />
                  <ServingsStepper value={wanted} onChange={setWanted} />
                </Row>
              )}
              {recipe.ingredients.length > 0 && (
                <Pressable onPress={() => router.push('/profile')} accessibilityRole="link" accessibilityLabel={t('plan.recipe.changeUnits')}>
                  <Muted>
                    {units === 'metric' ? t('plan.recipe.metric') : t('plan.recipe.us')} · <Text style={{ color: C.primary }}>{t('common.change')}</Text>
                  </Muted>
                </Pressable>
              )}
              {recipe.ingredients.length > 0 && bake && (
                <Row>
                  <Chip label={t('plan.recipe.weigh')} active={weigh} onPress={toggleWeigh} />
                </Row>
              )}
              {recipe.ingredients.map((ing) => {
                const staple = isStaple(ing.name, data.profile.staples);
                const swapped = chosen[ing.name];
                const have = staple || !!findItemFor(data.items, ing.name);
                const one = amountOf(ing);
                const amt = one ? displayAmount(one, ing.name, batches, units, eggOpts) : undefined;
                // "1 lb ripe strawberry, hulled and quartered": a note in the amount goes after the name.
                const line = ingredientParts(amt, ing.name);
                return (
                  <View key={ing.name} style={{ gap: 4 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>
                        {have || swapped ? '✓' : '○'}{' '}
                        {line.measure ? <Text style={{ fontWeight: '600' }}>{line.measure}</Text> : null}
                        {line.measure && line.name ? ' ' : null}
                        {line.name}
                        {line.note || null}
                        {ing.brand ? <Text style={{ color: C.muted, fontSize: 13 }}>{` (${t('plan.recipe.brandTip', { brand: ing.brand })})`}</Text> : null}
                        {!staple && isInSeasonIngredient(ing.name, today) ? (
                          <Text accessibilityLabel={t('plan.recipe.inSeason')} style={{ fontSize: 12 }}>
                            {' '}🍃
                          </Text>
                        ) : null}
                        {ing.optional ? <Text style={{ color: C.muted }}>{` ${t('plan.recipe.optional')}`}</Text> : null}
                        {ing.product && base.store ? (
                          <Text style={{ color: C.muted, fontSize: 13 }}>
                            {'\n'}   {storeName(base.store)}: {ing.product}
                            {ing.aisle ? ` · ${ing.aisle}` : ''}
                          </Text>
                        ) : null}
                      </Text>
                      <Text style={{ fontSize: 13, color: have || swapped ? C.primary : C.warn }}>
                        {staple
                          ? t('plan.recipe.staple')
                          : have
                            ? t('plan.recipe.haveIt')
                            : swapped
                              ? t('plan.recipe.swapped')
                              : ing.optional
                                ? ''
                                : t('plan.recipe.need')}
                      </Text>
                    </Row>
                    {!have && !ing.optional && <SwapHint name={ing.name} chosen={swapped} options={swapOptions(ing.name, swapCtx)} onPick={pickSwap} />}
                    {isProteinPowder(ing.name) && <ProteinPowderLink name={ing.name} allergies={data.planningProfile.allergies} recipeId={recipe.id} />}
                  </View>
                );
              })}
              {missing.length > 0 && (
                <Button label={t('plan.recipe.addMissing', { count: missing.length })} kind="secondary" onPress={addMissing} />
              )}
            </Card>

            {/* Baby-friendly dishes: what to change for the baby's portion (domain/baby.ts). */}
            {cooking && recipe.ingredients.length > 0 && <BabyNote recipe={cooking} />}

            {base.addOns && base.addOns.length > 0 && (
              <Card>
                <H2>{t('plan.recipe.addMore')}</H2>
                {base.addOns.map((a) => (
                  <Row key={a.name} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                    <Text style={{ fontSize: 14, color: C.text, flex: 1 }}>
                      <Text style={{ fontWeight: '600' }}>{a.product ?? a.name}</Text>: {a.note}
                    </Text>
                    <Chip label={t('plan.recipe.addToList')} onPress={() => addAddOn(a)} />
                  </Row>
                ))}
              </Card>
            )}
          </>
        }
        main={
          <>
            {(recipe.steps.length > 0 || recipe.ingredients.length > 0) && (
              <Button label={t('plan.recipe.startCooking')} onPress={startCooking} />
            )}
            <Card>
              <H2>{recipe.kind === 'assembly' ? t('plan.recipe.how') : t('plan.recipe.steps')}</H2>
              {batches > 1 && Number.isInteger(batches) && <Muted>{`${t('plan.recipe.batchAmounts', { n: batches })}${bigger}`}</Muted>}
              {!Number.isInteger(batches) && <Muted>{`${t('plan.recipe.servingsAmounts', { count: wanted })}${bigger}`}</Muted>}
              {pans.map((line) => (
                <Muted key={line}>{line}</Muted>
              ))}
              {recipe.steps.length === 0 && (
                <>
                  <Muted>
                    {mine
                      ? t('plan.recipe.noStepsMine')
                      : t('plan.recipe.noSteps')}
                  </Muted>
                  {mine && aiConfigured() && writeLocked && <PaidLock feature="ai_recipe" />}
                  {mine && (
                    <Row>
                      {aiConfigured() && !writeLocked && (
                        <Button
                          label={t('plan.recipe.writeWithAi')}
                          onPress={() => router.push({ pathname: '/new-recipe', params: { id: base.id, fill: '1' } })}
                        />
                      )}
                      <Button
                        label={t('plan.recipe.addSteps')}
                        kind="secondary"
                        onPress={() => router.push({ pathname: '/new-recipe', params: { id: base.id } })}
                      />
                    </Row>
                  )}
                </>
              )}
              {recipe.steps.map((st, idx) => (
                <Text key={idx} style={{ fontSize: 15, color: C.text, lineHeight: 22 }}>
                  {recipe.steps.length > 1 ? `${idx + 1}. ` : ''}
                  {displayStep(st, batches, foods, units, { weigh })}
                </Text>
              ))}
            </Card>

            {step === 'idle' && <Button label={t('plan.recipe.madeThis')} onPress={() => setStep('confirm')} />}
            {step === 'confirm' && (
              <Card>
                <H2>{t('plan.recipe.updateFood')}</H2>
                {changes.length === 0 && <Muted>{t('plan.recipe.nothingToUpdate')}</Muted>}
                {changes.map((c) => (
                  <Text key={c.id} style={{ color: C.text }}>
                    {c.kind === 'remove'
                      ? t('plan.recipe.usedUp', { name: c.name })
                      : t('plan.recipe.left', { name: c.name, amount: amountLabel(c.count, c.qtyLevel, t('plan.recipe.aLittle')) })}
                  </Text>
                ))}
                <Row>
                  <View style={{ flex: 1 }}>
                    <Button label={t('plan.recipe.confirm')} onPress={cooked} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button label={t('common.cancel')} kind="secondary" onPress={() => setStep('idle')} />
                  </View>
                </Row>
              </Card>
            )}
            {step === 'leftovers' && (
              <Card>
                <H2>{t('plan.recipe.anyLeftovers')}</H2>
                <Muted>{keeping ? keepLine(keeping) : t('plan.recipe.leftoversBody')}</Muted>
                {keeping && keeping.where !== 'freezer' && keeping.freezerDays > 0 && (
                  <Row>
                    <Chip label={t(`plan.keep.stay.${keeping.where}` as const)} active={!freezeLeft} onPress={() => setFreezeLeft(false)} />
                    <Chip label={t('plan.keep.freeze')} active={freezeLeft} onPress={() => setFreezeLeft(true)} />
                  </Row>
                )}
                <Row>
                  <Chip label={t('plan.recipe.noLeftovers')} onPress={() => saveLeftovers(0)} />
                  {Array.from({ length: Math.min(12, Math.max(4, servings - 1)) }, (_, i) => i + 1).map((n) => (
                    <Chip key={n} label={t('common.servings', { count: n })} onPress={() => saveLeftovers(n)} />
                  ))}
                </Row>
                {freezesAsDough(recipe) &&
                  (dough > 0 ? (
                    <Text style={{ color: C.primary }}>{t('plan.keep.doughSaved', { count: dough })}</Text>
                  ) : (
                    <View style={{ gap: 6 }}>
                      <Text style={{ color: C.text, fontWeight: '600' }}>{t('plan.keep.doughTitle')}</Text>
                      <Muted>{t('plan.keep.doughBody', { time: keepTimeText(DOUGH_FREEZER_DAYS) })}</Muted>
                      <Row>
                        {[6, 12, 24].map((n) => (
                          <Chip key={n} label={t('plan.keep.doughBalls', { count: n })} onPress={() => saveDough(n)} />
                        ))}
                      </Row>
                    </View>
                  ))}
              </Card>
            )}
            {step === 'done' && <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.recipe.doneMessage')}</Text>}
            {note && <Text style={{ color: C.primary }}>{note}</Text>}
            {step === 'done' && note && <LeftoverIdeas dish={recipe} />}

            <Card>
              <H2>{t('plan.recipe.rateIt')}</H2>
              <Row>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Pressable key={n} onPress={() => rate(n)} accessibilityLabel={t('plan.recipe.stars', { count: n })} hitSlop={6}>
                    <Text style={{ fontSize: 32, color: n <= stars ? C.star : C.border }}>★</Text>
                  </Pressable>
                ))}
              </Row>
              <Muted>{t('plan.recipe.ratingsShape')}</Muted>
            </Card>

            {step === 'done' && <Button label={t('common.back')} kind="secondary" onPress={() => router.back()} />}
          </>
        }
      />
      {/* Affiliate gear links: only for gear this recipe needs that you haven't marked as owned. */}
      <GearLinks recipe={{ ...recipe, notes: base.notes }} owned={data.profile.gear} recipeId={recipe.id} />
    </Page>
  );
}

/** Under a missing ingredient: swaps you can make with food you have, or the one you picked. */
function SwapHint({
  name,
  chosen,
  options,
  onPick,
}: {
  name: string;
  chosen?: Swap;
  options: { ready: Swap[]; buy: Swap[] };
  onPick: (name: string, sw: Swap | undefined) => void;
}) {
  const { t } = useT();
  const C = useColors();
  if (chosen) {
    return (
      <View style={{ paddingLeft: 18, gap: 2 }}>
        <Text style={{ fontSize: 13, color: C.primary }}>
          {t('plan.recipe.using', { foods: swapFoods(chosen), ratio: chosen.ratio, note: chosen.note })}
        </Text>
        <Pressable onPress={() => onPick(name, undefined)} accessibilityRole="button" accessibilityLabel={t('plan.recipe.undoSwapFor', { name })}>
          <Text style={{ fontSize: 13, color: C.muted, textDecorationLine: 'underline' }}>{t('plan.recipe.undoSwap')}</Text>
        </Pressable>
      </View>
    );
  }
  if (!options.ready.length && !options.buy.length) return null;
  return (
    <View style={{ paddingLeft: 18, gap: 4 }}>
      {options.ready.slice(0, 2).map((sw) => (
        <Pressable
          key={sw.id}
          onPress={() => onPick(name, sw)}
          accessibilityRole="button"
          accessibilityLabel={t('plan.recipe.useInsteadOf', { foods: swapFoods(sw), name })}
          style={{ backgroundColor: C.primarySoft, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10, alignSelf: 'flex-start' }}
        >
          <Text style={{ fontSize: 13, color: C.text }}>
            {t('plan.recipe.outOf', { name })} <Text style={{ fontWeight: '700' }}>{swapFoods(sw)}</Text> ({haveLabel(sw)}) · {sw.ratio}
          </Text>
        </Pressable>
      ))}
      {!options.ready.length && (
        <Text style={{ fontSize: 12, color: C.muted }}>
          {t('plan.recipe.orBuy', { foods: options.buy.slice(0, 2).map(swapFoods).join(`, ${t('common.or')} `) })}
        </Text>
      )}
    </View>
  );
}

function amountLabel(count: number, level: 'full' | 'half' | 'little', aLittle: string): string {
  const frac = level === 'half' ? '½' : aLittle;
  if (level === 'full') return String(count);
  return count > 1 ? `${count - 1} + ${frac}` : frac;
}

/** The video the recipe came from: tap to watch it in YouTube or Instagram. */
function VideoLink({ video }: { video: NonNullable<Recipe['video']> }) {
  const { t } = useT();
  const C = useColors();
  const platform = PLATFORM_NAME[video.platform];
  return (
    <Pressable
      onPress={() => Linking.openURL(video.url)}
      accessibilityRole="link"
      accessibilityLabel={t('plan.recipe.watchOn', { platform })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: 520 }}
    >
      {webLink(video.thumbnail) ? (
        <Image source={{ uri: video.thumbnail }} style={{ width: 120, aspectRatio: 16 / 9, borderRadius: 8, backgroundColor: C.border }} />
      ) : null}
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Text style={{ color: C.primary, fontWeight: '600' }}>
          {video.creator ? t('plan.recipe.watchCreator', { creator: video.creator, platform }) : t('plan.recipe.watchLink', { platform })}
        </Text>
        {video.recipeFrom === 'ai' ? (
          <Text style={{ color: C.muted, fontSize: 13 }}>
            {video.platform === 'youtube' ? t('plan.recipe.aiFromDescription') : t('plan.recipe.aiFromCaption')}
          </Text>
        ) : video.recipeFrom === 'site' ? (
          <Text style={{ color: C.muted, fontSize: 13 }}>{t('plan.recipe.fromSite')}</Text>
        ) : video.recipeFrom === 'inspired' ? (
          <Text style={{ color: C.muted, fontSize: 13 }}>{t('plan.recipe.inspired')}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}
