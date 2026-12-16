// Drinks: what you can make now with what's in My Food, what's one thing away, the
// one thing to buy that opens up the most drinks (never alcohol), and every drink.
// Off by default; Taste & settings turns it on. The phone app has zero-proof drinks
// only; on the web, "All drinks" adds cocktails (src/domain/drinks.ts).

import { useMemo, useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Link, router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { drinkShelf, glassLabel, isZeroProof } from '../domain/drinks';
import type { Recipe } from '../domain/types';
import * as repo from '../db/repo';
import { Button, Card, Chip, H2, Muted, Row, useColors } from '../components/ui';
import { Columns, Page, Segmented, useWide } from '../components/layout';
import { useT } from '../i18n/LanguageProvider';

type Filter = 'all' | 'zero';

function DrinkRow({ r, line, badge }: { r: Recipe; line?: string; badge: boolean }) {
  const { t } = useT();
  const C = useColors();
  const meta = [line, r.drink?.glass ? glassLabel(r.drink.glass) : '', badge && isZeroProof(r) ? t('drinks.zeroBadge') : '']
    .filter(Boolean)
    .join(' · ');
  return (
    <Link href={{ pathname: '/recipe/[id]', params: { id: r.id } }} asChild>
      <Pressable style={{ paddingVertical: 6 }} accessibilityRole="link">
        <Text style={{ fontSize: 16, color: C.text }}>{r.title}</Text>
        {meta ? <Muted>{meta}</Muted> : null}
      </Pressable>
    </Link>
  );
}

export default function DrinksScreen() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const data = useAppData();
  const wide = useWide();
  const [filter, setFilter] = useState<Filter>('all');
  const [note, setNote] = useState<string>();
  const showAll = data.drinksSetting === 'all';
  const pool = useMemo(
    () => (showAll && filter === 'zero' ? data.drinks.filter(isZeroProof) : data.drinks),
    [data.drinks, showAll, filter],
  );
  const { items, planningProfile } = data;
  const shelf = useMemo(() => drinkShelf(pool, items, planningProfile), [pool, items, planningProfile]);

  if (data.drinksSetting === 'off') {
    return (
      <Page title={t('drinks.title')}>
        <Card>
          <H2>{t('drinks.offTitle')}</H2>
          <Muted>{t('drinks.offBody')}</Muted>
          <Button label={t('drinks.hidden.openSettings')} kind="secondary" onPress={() => router.push('/profile')} />
        </Card>
      </Page>
    );
  }

  const intro = showAll ? t('drinks.introAll') : t('drinks.intro');
  // An unlock worth a mention opens up more than the one drink "one thing away" already shows.
  const unlocks = shelf.unlocks.filter((u) => u.drinks.length > 1).slice(0, 3);

  async function addToList(ingredient: string, count: number) {
    const n = await repo.addToShopping(db, [{ name: ingredient, reason: t('drinks.unlockReason', { count }) }]);
    setNote(n ? t('drinks.added') : t('plan.shopping.already'));
    await data.refresh();
  }

  const filterBar = showAll && (
    <Segmented
      options={[
        { label: t('drinks.filterAll'), value: 'all' as Filter },
        { label: t('drinks.filterZero'), value: 'zero' as Filter },
      ]}
      value={filter}
      onChange={setFilter}
    />
  );
  const unlockCard = unlocks.length > 0 && (
    <Card>
      <H2>{t('drinks.unlockTitle')}</H2>
      {unlocks.map((u) => (
        <Row key={u.ingredient} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>
            {t('drinks.unlockLine', { item: u.ingredient, count: u.drinks.length })}
          </Text>
          <Chip label={t('drinks.addToList')} onPress={() => addToList(u.ingredient, u.drinks.length)} />
        </Row>
      ))}
      {note && <Text style={{ color: C.primary }}>{note}</Text>}
    </Card>
  );
  const ready = (
    <>
      <Card>
        <H2>{t('drinks.makeNow')}</H2>
        {shelf.makeNow.length === 0 && <Muted>{t('drinks.makeNowEmpty')}</Muted>}
        {shelf.makeNow.map((m) => (
          <DrinkRow key={m.recipe.id} r={m.recipe} badge={showAll} />
        ))}
      </Card>
      {shelf.oneAway.length > 0 && (
        <Card>
          <H2>{t('drinks.oneAway')}</H2>
          {shelf.oneAway.map((m) => (
            <DrinkRow key={m.recipe.id} r={m.recipe} badge={showAll} line={t('drinks.oneAwayItem', { item: m.missing[0] })} />
          ))}
        </Card>
      )}
    </>
  );
  const everything = (
    <Card>
      <H2>{t('drinks.all')}</H2>
      {shelf.all.map((r) => (
        <DrinkRow key={r.id} r={r} badge={showAll} />
      ))}
    </Card>
  );

  // Phones: one column, what you can make first. Wide screens: the filter and what to buy on the side.
  return (
    <Page title={t('drinks.title')} subtitle={intro}>
      {wide ? (
        <Columns
          main={
            <>
              {ready}
              {everything}
            </>
          }
          side={
            <>
              {filterBar}
              {unlockCard}
            </>
          }
          sideWidth={340}
        />
      ) : (
        <>
          <Muted>{intro}</Muted>
          {filterBar}
          {ready}
          {unlockCard}
          {everything}
        </>
      )}
    </Page>
  );
}
