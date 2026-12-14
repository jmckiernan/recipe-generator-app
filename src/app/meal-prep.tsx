// Meal prep / batch cooking planner (feature #13).

import { useMemo, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { planMealPrep } from '../domain/mealPrep';
import * as repo from '../db/repo';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../components/ui';
import { Page } from '../components/layout';
import { BatchStepper } from '../components/BatchStepper';
import { useT } from '../i18n/LanguageProvider';

export default function MealPrep() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { items, allRecipes, planningProfile: profile, tasteRatings: ratings, refresh } = useAppData();
  const [dishes, setDishes] = useState(3);
  const [canBuy, setCanBuy] = useState(1);
  const [batches, setBatches] = useState(1);
  const [added, setAdded] = useState<string>();

  const plan = useMemo(
    () => planMealPrep(allRecipes, items, profile, ratings, { dishes, canBuy, batches }),
    [allRecipes, items, profile, ratings, dishes, canBuy, batches],
  );

  async function addShopping() {
    const n = await repo.addToShopping(
      db,
      plan.shopping.map((name) => ({ name, reason: t('plan.mealPrep.shoppingReason') })),
    );
    setAdded(n ? t('plan.shopping.added', { count: n }) : t('plan.shopping.already'));
    await refresh();
  }

  return (
    <Page title={t('plan.mealPrep.title')} maxWidth={980}>
      <Muted>{t('plan.mealPrep.intro')}</Muted>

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

          {plan.picks.map((p) => (
            <Link
              key={p.recipe.id}
              href={{ pathname: '/recipe/[id]', params: batches > 1 ? { id: p.recipe.id, batch: String(batches) } : { id: p.recipe.id } }}
              asChild
            >
              <Pressable>
                <Card>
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
                </Card>
              </Pressable>
            </Link>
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
              {added && <Text style={{ color: C.primary }}>{added}</Text>}
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
