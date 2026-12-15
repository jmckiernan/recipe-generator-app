// The recipe page for a drink (src/app/recipe/[id].tsx shows it for drink ids):
// what goes in, in bar measures, what you have, how to make it, the glass and the
// garnish. A drink with alcohol (web only) also says roughly how strong it is.
// No "I made this", ratings or bookmarks: the app keeps no record of drinks.
//
// DrinkHidden is the same page for a drink that Drinks is set to hide: drinks are
// off, or it has alcohol and this is the phone app (or zero-proof only is chosen).

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import type { Recipe } from '../domain/types';
import { barAmount, cocktailsFor, drinkHave, drinkStrength, glassLabel, isZeroProof, methodLabel, oneDecimal, splitAmount } from '../domain/drinks';
import { nameForAmount } from '../domain/scale';
import { displayStep, unitSystemFor } from '../domain/units';
import * as repo from '../db/repo';
import { confirm } from './confirm';
import { Button, Card, Chip, H1, H2, Muted, Row, useColors } from './ui';
import { Columns, Page, useWide } from './layout';
import { ServingsStepper } from './BatchStepper';
import { GearLinks } from './GearLinks';
import { useT } from '../i18n/LanguageProvider';

function BackLink() {
  const { t } = useT();
  const C = useColors();
  const wide = useWide();
  if (!wide) return null;
  return (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate('/drinks'))} accessibilityRole="link">
      <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.recipe.back')}</Text>
    </Pressable>
  );
}

export function DrinkDetail({ recipe }: { recipe: Recipe }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const data = useAppData();
  const base = recipe.servings && recipe.servings > 0 ? recipe.servings : 1;
  const [wanted, setWanted] = useState(base);
  const [note, setNote] = useState<string>();
  const factor = wanted / base;
  const units = unitSystemFor(data.profile.units);
  const has = useMemo(() => drinkHave(data.items, data.profile.staples), [data.items, data.profile.staples]);

  const zero = isZeroProof(recipe);
  const strength = zero ? undefined : drinkStrength(recipe);
  const mine = recipe.source === 'user';
  const info = recipe.drink;
  const missing = recipe.ingredients.filter((i) => !i.optional && !has(i.name));
  const foods = recipe.ingredients.map((i) => i.name);
  // Links between a cocktail and its zero-proof version: only when both can be shown.
  const showAll = data.drinksSetting === 'all';
  const zeroVersion = showAll && info?.zeroProofVersion ? data.findDrink(info.zeroProofVersion) : undefined;
  const cocktails = showAll && zero ? cocktailsFor(recipe.id, data.drinks) : [];

  async function addMissing() {
    const reason = t('drinks.listReason', { drink: recipe.title });
    const n = await repo.addToShopping(db, missing.map((i) => ({ name: i.name, reason })));
    setNote(n ? t('plan.shopping.added', { count: n }) : t('plan.shopping.already'));
    await data.refresh();
  }

  async function remove() {
    if (!(await confirm(t('plan.recipe.deleteTitle'), t('plan.recipe.deleteBody', { title: recipe.title }), t('common.delete')))) return;
    await repo.deleteRecipe(db, recipe.id);
    await data.refresh();
    router.replace('/drinks');
  }

  const open = (id: string) => router.push({ pathname: '/recipe/[id]', params: { id } });

  return (
    <Page maxWidth={1000}>
      <BackLink />
      <Stack.Screen options={{ title: t('drinks.detail.title') }} />
      <H1>{recipe.title}</H1>
      <Muted>
        {[
          recipe.minutes > 0 ? t('drinks.detail.minutes', { count: recipe.minutes }) : '',
          info?.glass ? glassLabel(info.glass) : '',
          info?.method ? methodLabel(info.method) : '',
          zero ? t('drinks.zeroBadge') : '',
          mine ? t('plan.recipe.yourRecipe') : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </Muted>
      {mine && (
        <Row>
          <Chip label={t('common.edit')} onPress={() => router.push({ pathname: '/new-recipe', params: { id: recipe.id } })} />
          <Chip label={t('common.delete')} onPress={remove} />
        </Row>
      )}
      {recipe.notes ? <Text style={{ color: C.text }}>📝 {recipe.notes}</Text> : null}
      {zeroVersion && (
        <Pressable onPress={() => open(zeroVersion.id)} accessibilityRole="link">
          <Text style={{ color: C.primary, fontWeight: '600' }}>{t('drinks.detail.zeroVersion', { title: zeroVersion.title })}</Text>
        </Pressable>
      )}
      {cocktails.length > 0 && (
        <View style={{ gap: 6 }}>
          <Muted>{t('drinks.detail.cocktailVersion')}</Muted>
          <Row>
            {cocktails.map((c) => (
              <Chip key={c.id} label={c.title} onPress={() => open(c.id)} />
            ))}
          </Row>
        </View>
      )}

      <Columns
        sideFirst
        sideWidth={380}
        side={
          <Card>
            <H2>{t('drinks.detail.ingredients')}</H2>
            {recipe.ingredients.length > 0 && <ServingsStepper value={wanted} onChange={setWanted} max={24} />}
            {recipe.ingredients.length > 0 && (
              <Pressable onPress={() => router.push('/profile')} accessibilityRole="link" accessibilityLabel={t('plan.recipe.changeUnits')}>
                <Muted>
                  {units === 'metric' ? t('plan.recipe.metric') : t('plan.recipe.us')} · <Text style={{ color: C.primary }}>{t('common.change')}</Text>
                </Muted>
              </Pressable>
            )}
            {recipe.ingredients.map((ing) => {
              const have = has(ing.name);
              const [qty, after] = splitAmount(ing.amount);
              const amt = barAmount(qty, ing.name, factor, units);
              return (
                <Row key={ing.name} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                  <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>
                    {have ? '✓' : '○'} {amt ? <Text style={{ fontWeight: '600' }}>{amt} </Text> : null}
                    {nameForAmount(amt, ing.name)}
                    {after}
                    {ing.optional ? <Text style={{ color: C.muted }}>{` ${t('plan.recipe.optional')}`}</Text> : null}
                  </Text>
                  <Text style={{ fontSize: 13, color: have ? C.primary : C.warn }}>
                    {have ? t('plan.recipe.haveIt') : ing.optional ? '' : t('plan.recipe.need')}
                  </Text>
                </Row>
              );
            })}
            {info?.garnish ? <Muted>{t('drinks.detail.garnish', { garnish: info.garnish })}</Muted> : null}
            {missing.length > 0 ? (
              <Button label={t('drinks.detail.addMissing', { count: missing.length })} kind="secondary" onPress={addMissing} />
            ) : recipe.ingredients.length > 0 ? (
              <Text style={{ color: C.primary, fontWeight: '600' }}>{t('drinks.detail.allHere')}</Text>
            ) : null}
            {note && <Text style={{ color: C.primary }}>{note}</Text>}
          </Card>
        }
        main={
          <>
            <Card>
              <H2>{t('drinks.detail.steps')}</H2>
              {factor !== 1 && <Muted>{t('plan.recipe.servingsAmounts', { count: wanted })}</Muted>}
              {recipe.steps.length === 0 && <Muted>{t('plan.recipe.noSteps')}</Muted>}
              {recipe.steps.map((st, idx) => (
                <Text key={idx} style={{ fontSize: 15, color: C.text, lineHeight: 22 }}>
                  {recipe.steps.length > 1 ? `${idx + 1}. ` : ''}
                  {displayStep(st, factor, foods, units)}
                </Text>
              ))}
            </Card>
            {strength && (
              <Card>
                <Text style={{ color: C.text, fontSize: 14 }}>
                  {t('drinks.detail.strength', {
                    count: Math.round(strength.standardDrinks * 10) / 10,
                    drinks: oneDecimal(strength.standardDrinks),
                    grams: Math.round(strength.grams),
                    abv: Math.round(strength.abv * 100),
                  })}
                </Text>
                <Muted>{t('drinks.detail.strengthNote')}</Muted>
              </Card>
            )}
          </>
        }
      />
      {/* Gear links only for tools a drink needs; the built-in drinks need none (a jar works as a shaker). */}
      <GearLinks recipe={recipe} owned={data.profile.gear} recipeId={recipe.id} />
    </Page>
  );
}

/** A link to a drink that Drinks is set to hide. */
export function DrinkHidden({ reason }: { reason: 'off' | 'alcohol' }) {
  const { t } = useT();
  const C = useColors();
  const { alcoholAllowed } = useAppData();
  // In the phone app no setting shows a drink with alcohol, so there's nothing to change.
  const canChange = reason === 'off' || alcoholAllowed;
  return (
    <Page>
      <BackLink />
      <Stack.Screen options={{ title: t('drinks.detail.title') }} />
      <H2>{reason === 'off' ? t('drinks.hidden.offTitle') : t('drinks.hidden.alcoholTitle')}</H2>
      <Muted>
        {reason === 'off' ? t('drinks.hidden.offBody') : alcoholAllowed ? t('drinks.hidden.alcoholBodyWeb') : t('drinks.hidden.alcoholBody')}
      </Muted>
      {canChange && <Button label={t('drinks.hidden.openSettings')} kind="secondary" onPress={() => router.push('/profile')} />}
      <Pressable onPress={() => router.navigate('/')} accessibilityRole="link">
        <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.notFound.goTonight')}</Text>
      </Pressable>
    </Page>
  );
}
