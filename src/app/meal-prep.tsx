// Meal prep / batch cooking planner (feature #13), with an optional make-ahead treat.
// The dishes come from the Meal prep collection (domain/mealPrepCollection), shown at the
// bottom of the page: search there to add any recipe, or take a dish out with its ✕.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { planMealPrep } from '../domain/mealPrep';
import { addedByYou, MEAL_PREP_ID } from '../domain/mealPrepCollection';
import type { Recipe } from '../domain/types';
import * as repo from '../db/repo';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../components/ui';
import { Page, type PressState } from '../components/layout';
import { BatchStepper } from '../components/BatchStepper';
import { keepLine } from '../components/keepText';
import { WhenReady } from '../components/WhenReady';
import { useMealPrepCollection } from '../components/useCollections';
import { useCollectionEditing } from '../components/MyCollections';
import { MealPrepCollectionCard } from '../components/MealPrepCollection';
import { countUse } from '../sync/featureUse';
import { useT } from '../i18n/LanguageProvider';

// Waits for the saved data: the collection leaves out allergens for whoever you're cooking for.
export default function MealPrep() {
  return (
    <WhenReady>
      <MealPrepScreen />
    </WhenReady>
  );
}

function MealPrepScreen() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { items, allRecipes, planningProfile: profile, tasteRatings: ratings, mealPrepChoices, refresh } = useAppData();
  const collection = useMealPrepCollection();
  const edit = useCollectionEditing();
  // The plan picks from the collection; never one with an allergen you added yourself.
  const pool = useMemo(() => collection.entries.filter((e) => !e.unsafe).map((e) => e.recipe), [collection]);
  const added = useMemo(() => addedByYou(mealPrepChoices), [mealPrepChoices]);
  /** The dish you just took out of the collection, for Undo. */
  const [tookOut, setTookOut] = useState<Recipe>();
  const [dishes, setDishes] = useState(3);
  const [canBuy, setCanBuy] = useState(1);
  const [batches, setBatches] = useState(1);
  const [addedNote, setAddedNote] = useState<string>();
  const [treat, setTreat] = useState(false);
  const [skipTreats, setSkipTreats] = useState<string[]>([]);
  /** "No other dessert fits", for the treat it was said about. */
  const [treatNote, setTreatNote] = useState<{ id: string; text: string }>();

  const plan = useMemo(
    () => planMealPrep(allRecipes, items, profile, ratings, { dishes, canBuy, batches, treat, skipTreats, pool, added }),
    [allRecipes, items, profile, ratings, dishes, canBuy, batches, treat, skipTreats, pool, added],
  );
  const treatPick = plan.treat?.pick.recipe;

  /** Another treat. With none to swap in, the one you have stays. */
  function swapTreat() {
    if (!treatPick) return;
    const skip = [...skipTreats, treatPick.id];
    const next = planMealPrep(allRecipes, items, profile, ratings, { dishes, canBuy, batches, treat: true, skipTreats: skip, pool, added });
    if (!next.treat) return setTreatNote({ id: treatPick.id, text: t('plan.week.noOtherTreat') });
    setTreatNote(undefined);
    setSkipTreats(skip);
  }

  /** Not this dish: it leaves the collection, and the plan picks another. */
  async function takeOut(r: Recipe) {
    await edit.setIn(MEAL_PREP_ID, r, false);
    setTookOut(r);
  }
  async function undoTakeOut() {
    if (!tookOut) return;
    await edit.setIn(MEAL_PREP_ID, tookOut, true);
    setTookOut(undefined);
  }

  async function addShopping() {
    const n = await repo.addToShopping(
      db,
      plan.shopping.map((name) => ({ name, reason: t('plan.mealPrep.shoppingReason') })),
    );
    setAddedNote(n ? t('plan.shopping.added', { count: n }) : t('plan.shopping.already'));
    await refresh();
  }

  return (
    <Page title={t('plan.mealPrep.title')} maxWidth={980}>
      <Muted>{t('plan.mealPrep.intro')}</Muted>
      <Muted>{t('plan.mealPrep.fromCollection')}</Muted>

      <Card>
        <H2>{t('plan.mealPrep.howMany')}</H2>
        <Row>
          {[2, 3, 4, 5].map((n) => (
            <Chip key={n} label={`${n}`} active={dishes === n} onPress={() => setDishes(n)} />
          ))}
        </Row>
        <H2>{t('plan.mealPrep.willingToBuy')}</H2>
        <Row>
          {[0, 1, 2, 3].map((n) => (
            <Chip key={n} label={n === 0 ? t('plan.shopping.nothing') : t('plan.shopping.upTo', { count: n })} active={canBuy === n} onPress={() => setCanBuy(n)} />
          ))}
        </Row>
        <BatchStepper label={t('plan.mealPrep.batchLabel')} value={batches} onChange={setBatches} />
        <Row>
          <Chip
            label={t('plan.mealPrep.treat')}
            active={treat}
            onPress={() => {
              if (!treat) countUse('prep_treat');
              setTreat(!treat);
            }}
          />
          <Muted>{t('plan.mealPrep.treatHint')}</Muted>
        </Row>
      </Card>

      {plan.picks.length === 0 ? (
        <Muted>{t('plan.mealPrep.notEnough')}</Muted>
      ) : (
        <>
          <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
            <Text style={{ fontSize: 16, color: C.text, fontWeight: '600' }}>
              {t('plan.mealPrep.about', { servings: plan.totalServings, count: plan.picks.length })}
            </Text>
            {plan.usesExpiring.length > 0 && <Text style={{ color: C.text }}>{t('plan.mealPrep.usesUp', { foods: plan.usesExpiring.join(', ') })}</Text>}
          </Card>

          {tookOut && (
            <Row>
              <Muted>{t('plan.mealPrep.tookOut', { title: tookOut.title })}</Muted>
              <Pressable onPress={undoTakeOut} accessibilityRole="button" hitSlop={8}>
                <Text style={{ color: C.primary, fontWeight: '600' }}>{t('common.undo')}</Text>
              </Pressable>
            </Row>
          )}

          {plan.picks.map((p) => (
            // The ✕ is a sibling of the link, not inside it: a button inside a link is one control too many.
            <View key={p.recipe.id}>
              <Link
                href={{ pathname: '/recipe/[id]', params: batches > 1 ? { id: p.recipe.id, batch: String(batches) } : { id: p.recipe.id } }}
                asChild
              >
                <Pressable>
                  <Card style={{ paddingRight: 52 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 17, fontWeight: '600', color: C.text, flexShrink: 1 }}>
                        {p.recipe.title}
                        {batches > 1 ? ` ×${batches}` : ''}
                      </Text>
                      <Muted>{t('common.minutes', { count: p.recipe.minutes })}</Muted>
                    </Row>
                    <Muted>
                      {p.missing.length
                        ? t('plan.mealPrep.servingsNeed', { count: (p.recipe.servings ?? 2) * batches, foods: p.missing.join(', ') })
                        : t('plan.mealPrep.servingsHave', { count: (p.recipe.servings ?? 2) * batches })}
                    </Muted>
                    {added.has(p.recipe.id) && <Text style={{ color: C.primary, fontSize: 13, fontWeight: '600' }}>{t('plan.mealPrep.youAdded')}</Text>}
                  </Card>
                </Pressable>
              </Link>
              <Pressable
                onPress={() => takeOut(p.recipe)}
                accessibilityRole="button"
                accessibilityLabel={t('plan.mealPrep.takeOutLabel', { title: p.recipe.title })}
                hitSlop={6}
                style={({ hovered }: PressState) => ({
                  position: 'absolute',
                  top: 12,
                  right: 12,
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: hovered ? C.dangerSoft : C.bg,
                })}
              >
                <Text style={{ color: C.muted, fontSize: 13, fontWeight: '700' }}>✕</Text>
              </Pressable>
            </View>
          ))}

          {treat &&
            (plan.treat && treatPick ? (
              <Card>
                <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase' }}>{t('plan.mealPrep.treat')}</Text>
                <Link href={{ pathname: '/recipe/[id]', params: { id: treatPick.id } }} asChild>
                  <Pressable>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 17, fontWeight: '600', color: C.text, flexShrink: 1 }}>{treatPick.title}</Text>
                      <Muted>{t('common.minutes', { count: treatPick.minutes })}</Muted>
                    </Row>
                  </Pressable>
                </Link>
                <Muted>
                  {plan.treat.pick.missing.length
                    ? t('plan.mealPrep.servingsNeed', { count: treatPick.servings ?? 2, foods: plan.treat.pick.missing.join(', ') })
                    : t('plan.mealPrep.servingsHave', { count: treatPick.servings ?? 2 })}
                </Muted>
                <Muted>{keepLine(plan.treat.keeping)}</Muted>
                {plan.treat.freezeHalf && <Text style={{ color: C.text }}>❄️ {t('plan.mealPrep.freezeHalf')}</Text>}
                <Row>
                  <Chip label={t('plan.week.swap')} onPress={swapTreat} />
                </Row>
                {treatNote?.id === treatPick.id && <Muted>{treatNote.text}</Muted>}
              </Card>
            ) : (
              <Card>
                <Muted>{t('plan.mealPrep.noTreat')}</Muted>
              </Card>
            ))}

          <Card>
            <H2>{t('plan.mealPrep.gamePlan')}</H2>
            {plan.order.map((title, i) => (
              <Text key={title} style={{ color: C.text, fontSize: 15 }}>
                {t(i === 0 ? 'plan.mealPrep.first' : 'plan.mealPrep.then', { n: i + 1, title })}
              </Text>
            ))}
            <Muted>{t('plan.mealPrep.longestFirst')}</Muted>
          </Card>

          {plan.shopping.length > 0 && (
            <Card>
              <H2>{t('plan.mealPrep.toBuy')}</H2>
              <Text style={{ color: C.text }}>{plan.shopping.join(', ')}</Text>
              <Button label={t('plan.shopping.addToList')} kind="secondary" onPress={addShopping} />
              {addedNote && <Text style={{ color: C.primary }}>{addedNote}</Text>}
            </Card>
          )}
        </>
      )}

      <MealPrepCollectionCard collection={collection} />
    </Page>
  );
}
