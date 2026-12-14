// Recipe detail: bookmark ("want to cook") and like, lighter / classic / hearty
// versions, what you have vs need, steps, "I made this" (updates My Food + saves
// leftovers), and star rating. Your own recipes and ideas can be edited, filled
// in by the AI, or deleted. Missing ingredients offer swaps from food you have,
// and "Start cooking" opens cook mode (src/app/cook/[id].tsx).

import { useCallback, useMemo, useState } from 'react';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { amountFor } from '../../data/amounts';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { findItemFor } from '../../domain/inventory';
import { cookingChanges } from '../../domain/remix';
import { isStaple } from '../../domain/matcher';
import { isInSeasonIngredient } from '../../domain/seasonal';
import { makeVariant, parseVariantId } from '../../domain/variants';
import { defaultStyle } from '../../domain/nutrition';
import { siteName } from '../../domain/recipeImport';
import { versionLinks } from '../../domain/bankVersions';
import { shoppingFor } from '../../domain/storeMeals';
import { storeName, storeProducts } from '../../data/storeMeals';
import type { Recipe, Style } from '../../domain/types';
import { PLATFORM_NAME } from '../../domain/social';
import * as repo from '../../db/repo';
import { Button, useColors, Card, Chip, H1, H2, Muted, Row } from '../../components/ui';
import { Columns, Page, Segmented, useWide } from '../../components/layout';
import { BatchStepper, ServingsStepper } from '../../components/BatchStepper';
import { CookingForNote } from '../../components/CookingForNote';
import { batchesFor } from '../../domain/household';
import { LeftoverIdeas } from '../../components/LeftoverRemix';
import { nameForAmount } from '../../domain/scale';
import { displayAmount, displayStep, servingsFactor, unitSystemFor } from '../../domain/units';
import { isIdea, minutesLabel } from '../../domain/userRecipe';
import { aiConfigured } from '../../ai/client';
import { confirm } from '../../components/confirm';
import { RecipeCost } from '../../components/RecipeCost';
import { applySwaps, decodeSwaps, encodeSwaps, haveLabel, swapFoods, swapOptions, type ChosenSwaps, type Swap } from '../../domain/swaps';
import { takeMade } from '../../lib/cookSession';
import { shareRecipe } from '../../lib/shareRecipe';
import { RecipeNotFound } from '../../components/RecipeNotFound';
import { GearLinks } from '../../components/GearLinks';

const STYLES: { key: Style; label: string }[] = [
  { key: 'lighter', label: 'Lighter' },
  { key: 'classic', label: 'Classic' },
  { key: 'hearty', label: 'Hearty' },
];

export default function RecipeScreen() {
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
  // An explicit version in the link wins; otherwise your goal picks the default.
  const [style, setStyle] = useState<Style>(parsed.style !== 'classic' ? parsed.style : defaultStyle(data.profile.goal));
  const existing = data.ratings.find((r) => r.recipeId === dishId)?.stars ?? 0;
  const [stars, setStars] = useState(existing);
  const [step, setStep] = useState<'idle' | 'confirm' | 'leftovers' | 'done'>('idle');
  const [note, setNote] = useState<string>();
  const [shareNote, setShareNote] = useState<string>();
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
    };
  }, [base, data.planningProfile.allergies, data.profile.staples, data.items]);

  const { findRecipe, bankVersions } = data;
  const links = useMemo(() => versionLinks(findRecipe(dishId), bankVersions.get(dishId)), [findRecipe, bankVersions, dishId]);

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
    await data.refresh();
    setStep(recipe.kind === 'assembly' ? 'done' : 'leftovers');
  }

  async function saveLeftovers(n: number) {
    if (!recipe) return;
    await repo.addLeftovers(db, recipe, n);
    await data.refresh();
    setStep('done');
    if (n > 0) setNote(`Saved ${n} serving${n === 1 ? '' : 's'} of leftovers. They'll show up on Tonight.`);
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
    if (!(await confirm('Delete this recipe?', `“${base.title}” will be removed from My recipes.`, 'Delete'))) return;
    await repo.deleteRecipe(db, base.id);
    await data.refresh();
    router.replace('/recipes');
  }

  async function addMissing() {
    if (!recipe || !base) return;
    // Store meals list products by their shelf name, under the store.
    const n = await repo.addToShopping(db, shoppingFor({ ...recipe, title: base.title, store: base.store }, missing));
    setNote(n ? `Added ${n} to your shopping list${base.store ? ` under ${storeName(base.store)}` : ''}` : 'Already on your list');
    await data.refresh();
  }

  async function addAddOn(a: { name: string; product?: string }) {
    if (!base) return;
    const n = await repo.addToShopping(db, [{ name: (a.product ?? a.name).toLowerCase(), reason: `for ${base.title}`, store: base.store }]);
    setNote(n ? `Added ${a.product ?? a.name} to your shopping list` : 'Already on your list');
    await data.refresh();
  }

  const baseServings = recipe.servings ?? 2;
  const servings = wanted;
  const foods = recipe.ingredients.map((i) => i.name);

  return (
    <Page maxWidth={1100}>
      {wide && (
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))} accessibilityRole="link">
          <Text style={{ color: C.primary, fontWeight: '600' }}>← Back</Text>
        </Pressable>
      )}
      <Stack.Screen options={{ title: mine && idea ? 'Your idea' : recipe.kind === 'assembly' ? 'Quick idea' : 'Recipe' }} />
      <H1>{base.title}</H1>
      <Muted>
        {[
          minutesLabel(recipe),
          `${servings} serving${servings === 1 ? '' : 's'}`,
          recipe.cuisine,
          mine ? (idea ? 'your idea, no recipe yet' : 'your recipe') : recipe.kind === 'assembly' ? 'no recipe needed' : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </Muted>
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
          label={mark?.bookmarked ? '🔖 Bookmarked' : '🔖 Bookmark'}
          active={!!mark?.bookmarked}
          onPress={() => setMark({ bookmarked: !mark?.bookmarked })}
        />
        <Chip label={mark?.liked ? '♥ Liked' : '♡ Like'} active={!!mark?.liked} onPress={() => setMark({ liked: !mark?.liked })} />
        {mine && <Chip label="Edit" onPress={() => router.push({ pathname: '/new-recipe', params: { id: base.id } })} />}
        {mine && <Chip label="Delete" onPress={remove} />}
        <Chip
          label="↗ Share"
          onPress={async () => setShareNote(await shareRecipe(base, (n) => amountFor(base.id, n, baseServings)))}
        />
      </Row>
      {shareNote && <Muted>{shareNote}</Muted>}
      {(mark?.bookmarked || mark?.liked) && (
        <Muted>
          {mark.bookmarked && mark.liked
            ? 'In Want to cook and Liked. Liked recipes help build your taste profile.'
            : mark.bookmarked
              ? 'Saved to Want to cook in My recipes.'
              : 'Liked. This helps build your taste profile.'}
        </Muted>
      )}
      {base.notes && <Text style={{ color: C.text }}>📝 {base.notes}</Text>}
      {base.why && <Text style={{ fontStyle: 'italic', color: C.text }}>{base.why}</Text>}
      {base.video && <VideoLink video={base.video} />}
      {base.sourceUrl && base.sourceUrl !== base.video?.url && (
        <Pressable onPress={() => Linking.openURL(base.sourceUrl!)}>
          <Text style={{ color: C.primary, fontWeight: '600' }}>Full recipe on {siteName(base.sourceUrl)} ↗</Text>
        </Pressable>
      )}
      {base.copycat && (
        <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
          <Text style={{ color: C.text }}>
            Homemade take on {base.copycat.restaurant}&apos;s {base.copycat.dish}. About ${base.copycat.savingsPerServing} cheaper per
            serving.
          </Text>
        </Card>
      )}

      {base.store && (
        <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
          <Text style={{ color: C.text }}>
            A {storeName(base.store)} meal: {storeProducts(base).length} thing{storeProducts(base).length === 1 ? '' : 's'} from the
            store plus what you add. Stores change what they carry, so check the shelf, and check the label for allergens.
          </Text>
          <Pressable onPress={() => router.push({ pathname: '/store-meals', params: { store: base.store } })} accessibilityRole="link">
            <Text style={{ color: C.primary, fontWeight: '600' }}>More {storeName(base.store)} meals ›</Text>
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
                <Segmented
                  label="Version · calories per serving"
                  options={STYLES.map((st) => ({ label: `${st.label} ≈${variants[st.key].kcal}`, value: st.key }))}
                  value={style}
                  onChange={setStyle}
                />
                <Text style={{ color: C.text, fontSize: 14 }}>
                  Per serving ≈ {shown.macros.kcal} kcal · {shown.macros.protein} g protein · {shown.macros.carbs} g carbs ·{' '}
                  {shown.macros.fat} g fat
                </Text>
                <Muted>
                  {base.nutrition
                    ? style === 'classic'
                      ? 'Worked out from the recipe.'
                      : 'Worked out from the recipe, with a rough adjustment for this version.'
                    : 'Rough estimates, to compare versions.'}
                </Muted>
                {shown.changes.map((c) => (
                  <Text key={c} style={{ color: C.text, fontSize: 14 }}>
                    • {c}
                  </Text>
                ))}
              </Card>
            )}

            <Card>
              <H2>Ingredients</H2>
              {recipe.ingredients.length === 0 && (
                <Muted>{mine ? 'No ingredients yet. Edit to add the ones you know.' : 'No ingredients listed.'}</Muted>
              )}
              {recipe.ingredients.length > 0 && (
                <Row style={{ gap: 16 }}>
                  <BatchStepper value={batches} onChange={(n) => setWanted(Math.round(baseServings * n))} />
                  <ServingsStepper value={wanted} onChange={setWanted} />
                </Row>
              )}
              {recipe.ingredients.length > 0 && (
                <Pressable onPress={() => router.push('/profile')} accessibilityRole="link" accessibilityLabel="Change units in Taste and settings">
                  <Muted>
                    {units === 'metric' ? 'Metric (g, ml, °C)' : 'US (cups, oz, °F)'} · <Text style={{ color: C.primary }}>change</Text>
                  </Muted>
                </Pressable>
              )}
              {recipe.ingredients.map((ing) => {
                const staple = isStaple(ing.name, data.profile.staples);
                const swapped = chosen[ing.name];
                const have = staple || !!findItemFor(data.items, ing.name);
                const one = ing.amount ?? amountFor(base.id, ing.name, baseServings);
                const amt = one ? displayAmount(one, ing.name, batches, units) : undefined;
                return (
                  <View key={ing.name} style={{ gap: 4 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>
                        {have || swapped ? '✓' : '○'}{' '}
                        {amt ? <Text style={{ fontWeight: '600' }}>{amt} </Text> : null}
                        {nameForAmount(amt, ing.name)}
                        {!staple && isInSeasonIngredient(ing.name, today) ? (
                          <Text accessibilityLabel="In season" style={{ fontSize: 12 }}>
                            {' '}🍃
                          </Text>
                        ) : null}
                        {ing.optional ? <Text style={{ color: C.muted }}> optional</Text> : null}
                        {ing.product && base.store ? (
                          <Text style={{ color: C.muted, fontSize: 13 }}>
                            {'\n'}   {storeName(base.store)}: {ing.product}
                            {ing.aisle ? ` · ${ing.aisle}` : ''}
                          </Text>
                        ) : null}
                      </Text>
                      <Text style={{ fontSize: 13, color: have || swapped ? C.primary : C.warn }}>
                        {staple ? 'staple' : have ? 'have it' : swapped ? 'swapped' : ing.optional ? '' : 'need'}
                      </Text>
                    </Row>
                    {!have && !ing.optional && <SwapHint name={ing.name} chosen={swapped} options={swapOptions(ing.name, swapCtx)} onPick={pickSwap} />}
                  </View>
                );
              })}
              {missing.length > 0 && (
                <Button label={`Add ${missing.length} missing to shopping list`} kind="secondary" onPress={addMissing} />
              )}
            </Card>

            {base.addOns && base.addOns.length > 0 && (
              <Card>
                <H2>Add more</H2>
                {base.addOns.map((a) => (
                  <Row key={a.name} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                    <Text style={{ fontSize: 14, color: C.text, flex: 1 }}>
                      <Text style={{ fontWeight: '600' }}>{a.product ?? a.name}</Text>: {a.note}
                    </Text>
                    <Chip label="+ List" onPress={() => addAddOn(a)} />
                  </Row>
                ))}
              </Card>
            )}
          </>
        }
        main={
          <>
            {(recipe.steps.length > 0 || recipe.ingredients.length > 0) && (
              <Button label="👩‍🍳 Start cooking" onPress={startCooking} />
            )}
            <Card>
              <H2>{recipe.kind === 'assembly' ? 'How' : 'Steps'}</H2>
              {batches > 1 && Number.isInteger(batches) && (
                <Muted>Amounts below are for your {batches}x batch. A bigger batch may need a larger pan or a few extra minutes.</Muted>
              )}
              {!Number.isInteger(batches) && (
                <Muted>
                  Amounts below are for {wanted} serving{wanted === 1 ? '' : 's'}, rounded to easy measures.
                  {batches > 1 ? ' A bigger batch may need a larger pan or a few extra minutes.' : ''}
                </Muted>
              )}
              {recipe.steps.length === 0 && (
                <>
                  <Muted>
                    {mine
                      ? 'No steps yet. This is saved as an idea. Add steps yourself, or let FridgeChef write the recipe.'
                      : 'No steps listed.'}
                  </Muted>
                  {mine && (
                    <Row>
                      {aiConfigured() && (
                        <Button
                          label="Write the full recipe with AI"
                          onPress={() => router.push({ pathname: '/new-recipe', params: { id: base.id, fill: '1' } })}
                        />
                      )}
                      <Button
                        label="Add steps"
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
                  {displayStep(st, batches, foods, units)}
                </Text>
              ))}
            </Card>

            {step === 'idle' && <Button label="I made this" onPress={() => setStep('confirm')} />}
            {step === 'confirm' && (
              <Card>
                <H2>Update your food?</H2>
                {changes.length === 0 && <Muted>Nothing to update.</Muted>}
                {changes.map((c) => (
                  <Text key={c.id} style={{ color: C.text }}>
                    {c.kind === 'remove' ? `• ${c.name}: used up` : `• ${c.name}: ${amountLabel(c.count, c.qtyLevel)} left`}
                  </Text>
                ))}
                <Row>
                  <View style={{ flex: 1 }}>
                    <Button label="Confirm" onPress={cooked} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button label="Cancel" kind="secondary" onPress={() => setStep('idle')} />
                  </View>
                </Row>
              </Card>
            )}
            {step === 'leftovers' && (
              <Card>
                <H2>Any leftovers?</H2>
                <Muted>We&apos;ll remind you to eat them before they go bad (about 4 days).</Muted>
                <Row>
                  <Chip label="None" onPress={() => saveLeftovers(0)} />
                  {Array.from({ length: Math.min(12, Math.max(4, servings - 1)) }, (_, i) => i + 1).map((n) => (
                    <Chip key={n} label={`${n} serving${n === 1 ? '' : 's'}`} onPress={() => saveLeftovers(n)} />
                  ))}
                </Row>
              </Card>
            )}
            {step === 'done' && <Text style={{ color: C.primary, fontWeight: '600' }}>Nice! Your food list is updated. How was it?</Text>}
            {note && <Text style={{ color: C.primary }}>{note}</Text>}
            {step === 'done' && note && <LeftoverIdeas dish={recipe} />}

            <Card>
              <H2>Rate it</H2>
              <Row>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Pressable key={n} onPress={() => rate(n)} accessibilityLabel={`${n} stars`} hitSlop={6}>
                    <Text style={{ fontSize: 32, color: n <= stars ? C.star : C.border }}>★</Text>
                  </Pressable>
                ))}
              </Row>
              <Muted>Ratings shape what gets suggested next.</Muted>
            </Card>

            {step === 'done' && <Button label="Back" kind="secondary" onPress={() => router.back()} />}
          </>
        }
      />
      {/* Affiliate gear links: only for gear this recipe needs that you haven't marked as owned. */}
      <GearLinks recipe={{ ...recipe, notes: base.notes }} owned={data.profile.gear} />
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
  const C = useColors();
  if (chosen) {
    return (
      <View style={{ paddingLeft: 18, gap: 2 }}>
        <Text style={{ fontSize: 13, color: C.primary }}>
          ↻ Using {swapFoods(chosen)} instead: {chosen.ratio}. {chosen.note}
        </Text>
        <Pressable onPress={() => onPick(name, undefined)} accessibilityRole="button" accessibilityLabel={`Undo the swap for ${name}`}>
          <Text style={{ fontSize: 13, color: C.muted, textDecorationLine: 'underline' }}>Undo swap</Text>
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
          accessibilityLabel={`Use ${swapFoods(sw)} instead of ${name}`}
          style={{ backgroundColor: C.primarySoft, borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10, alignSelf: 'flex-start' }}
        >
          <Text style={{ fontSize: 13, color: C.text }}>
            Out of {name}? Use <Text style={{ fontWeight: '700' }}>{swapFoods(sw)}</Text> ({haveLabel(sw)}) · {sw.ratio}
          </Text>
        </Pressable>
      ))}
      {!options.ready.length && (
        <Text style={{ fontSize: 12, color: C.muted }}>Or buy {options.buy.slice(0, 2).map(swapFoods).join(', or ')} to swap in.</Text>
      )}
    </View>
  );
}

function amountLabel(count: number, level: 'full' | 'half' | 'little'): string {
  const frac = level === 'half' ? '½' : 'a little';
  if (level === 'full') return String(count);
  return count > 1 ? `${count - 1} + ${frac}` : frac;
}

/** The video the recipe came from: tap to watch it in YouTube or Instagram. */
function VideoLink({ video }: { video: NonNullable<Recipe['video']> }) {
  const C = useColors();
  const platform = PLATFORM_NAME[video.platform];
  return (
    <Pressable
      onPress={() => Linking.openURL(video.url)}
      accessibilityRole="link"
      accessibilityLabel={`Watch on ${platform}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, maxWidth: 520 }}
    >
      {video.thumbnail ? (
        <Image source={{ uri: video.thumbnail }} style={{ width: 120, aspectRatio: 16 / 9, borderRadius: 8, backgroundColor: C.border }} />
      ) : null}
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Text style={{ color: C.primary, fontWeight: '600' }}>
          ▶ Watch{video.creator ? ` ${video.creator}` : ''} on {platform} ↗
        </Text>
        {video.recipeFrom === 'ai' ? (
          <Text style={{ color: C.muted, fontSize: 13 }}>AI copied this recipe from the {video.platform === 'youtube' ? 'description' : 'caption'}. Check amounts against the video.</Text>
        ) : video.recipeFrom === 'site' ? (
          <Text style={{ color: C.muted, fontSize: 13 }}>Written recipe from the creator&apos;s website.</Text>
        ) : null}
      </View>
    </Pressable>
  );
}
