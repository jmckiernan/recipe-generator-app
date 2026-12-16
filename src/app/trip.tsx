// Trip mode: going out of town (domain/trip). Pick when you leave and how many nights,
// and see your food sorted: dinners to cook before you go, what to freeze (with how),
// what to cook and then freeze, what to give away, and what's fine until you're back.
// "Save my trip" keeps it (settings key 'trip'), so Tonight shows it until you're back.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { addDays, toISODate } from '../domain/shelfLife';
import {
  MAX_NIGHTS,
  needsAction,
  planTrip,
  TRIP_GROUPS,
  tripCurrent,
  tripFrom,
  tripNights,
  tripUnderway,
  type Trip as TripDates,
  type TripGroup,
  type TripItem,
} from '../domain/trip';
import type { InventoryItem } from '../domain/types';
import { Button, Card, Chip, ExpiryBadge, H2, Muted, Row, useColors } from '../components/ui';
import { Page } from '../components/layout';
import { WhenReady } from '../components/WhenReady';
import { DateField } from '../components/DateField';
import { tripDay, useSavedTrip } from '../components/useTrip';
import { track } from '../lib/analytics';
import { joinList } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

/** Groups whose food you could still cook with before you go. */
const COOK_WITH: readonly TripGroup[] = ['freeze', 'cook', 'giveAway'];
/** Leave-day choices: today and the next six days. */
const LEAVE_DAYS = 7;
/** The furthest ahead a trip can start, in days. */
const MAX_LEAVE_AHEAD = 90;
const DEFAULT_NIGHTS = 4;
/** Dinners before a trip may need one thing from the store: with nothing, few dinners fit. Its "Buy:" line says what. */
const CAN_BUY = 1;

export default function TripScreen() {
  return (
    <WhenReady>
      <SavedTrip />
    </WhenReady>
  );
}

/** Opens on the saved trip, if there is one and you're not back yet. */
function SavedTrip() {
  const saved = useSavedTrip();
  if (saved === undefined) return null;
  return <Trip saved={saved} initial={tripCurrent(saved) ? saved : null} />;
}

function Trip({ saved, initial }: { saved: TripDates | null; initial: TripDates | null }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { items, allRecipes, planningProfile: profile, tasteRatings: ratings, bankVersions, refresh } = useAppData();
  const today = toISODate(new Date());

  const [leave, setLeave] = useState(initial?.leave ?? today);
  const [nights, setNights] = useState(initial ? Math.max(1, tripNights(initial)) : DEFAULT_NIGHTS);
  const [note, setNote] = useState<string>();
  /** What "Add to shopping list" did, shown under it. */
  const [shopNote, setShopNote] = useState<string>();
  const [showFine, setShowFine] = useState(false);
  const [busy, setBusy] = useState(false);

  const trip = useMemo(() => tripFrom(leave, nights), [leave, nights]);
  const isSaved = !!saved && saved.leave === trip.leave && saved.back === trip.back;
  const underway = tripUnderway(trip);
  const plan = useMemo(
    () => planTrip(allRecipes, items, profile, ratings, trip, { canBuy: CAN_BUY, versions: bankVersions }),
    [allRecipes, items, profile, ratings, trip, bankVersions],
  );
  const todo = needsAction(plan);

  // A trip you've already left on keeps its leave day in the chips.
  const leaveChoices = useMemo(() => {
    const days = Array.from({ length: LEAVE_DAYS }, (_, d) => addDays(today, d));
    return leave < today ? [leave, ...days] : days;
  }, [today, leave]);
  const leaveLabel = (iso: string) => (iso === today ? t('trip.today') : iso === addDays(today, 1) ? t('trip.tomorrow') : tripDay(iso));

  async function save() {
    track('trip_saved', { nights, days_before: plan.daysBefore, at_risk: todo });
    await repo.saveTrip(db, trip);
    setNote(t('trip.saved'));
  }
  async function clear() {
    await repo.saveTrip(db, null);
    setNote(undefined);
  }

  async function freeze(list: InventoryItem[]) {
    setBusy(true);
    try {
      for (const i of list) await repo.freezeItem(db, i);
      await refresh();
      setNote(t('trip.frozen', { count: list.length }));
    } finally {
      setBusy(false);
    }
  }
  /** Recipes that use these foods (Cook with these, as from My food). */
  function cookWith(list: InventoryItem[]) {
    router.push({ pathname: '/cook-with', params: { ids: list.map((i) => i.id).join(',') } });
  }
  async function finish(item: InventoryItem, outcome: 'used' | 'tossed') {
    setBusy(true);
    try {
      await repo.removeItem(db, item, outcome);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const row = (entry: TripItem) => {
    const { item, group, freeze: info, meals } = entry;
    const tip = (group === 'freeze' || group === 'cook') && info.tip ? t(`trip.tips.${info.tip}` as const) : undefined;
    return (
      <View key={item.id} style={{ gap: 2, paddingVertical: 4 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ fontSize: 15, color: C.text, flexShrink: 1 }}>{item.name}</Text>
          <ExpiryBadge expiresAt={item.expiresAt} estimated={item.expiryEstimated} dateKind={item.dateKind} />
        </Row>
        {group !== 'use' && meals.length > 0 && <Muted>{t('trip.usedSome', { meals: joinList(meals) })}</Muted>}
        {tip ? <Muted>{tip}</Muted> : null}
        {group !== 'use' && group !== 'fine' && (
          <Row style={{ gap: 16 }}>
            {COOK_WITH.includes(group) && (
              <Pressable onPress={() => cookWith([item])} accessibilityRole="link" hitSlop={6}>
                <Text style={{ color: C.primary, fontWeight: '600' }}>{t('trip.recipes')}</Text>
              </Pressable>
            )}
            {group === 'freeze' && (
              <Pressable onPress={() => freeze([item])} disabled={busy} accessibilityRole="button" hitSlop={6}>
                <Text style={{ color: C.primary, fontWeight: '600' }}>{t('trip.freezeIt')}</Text>
              </Pressable>
            )}
            {group === 'giveAway' && (
              <Pressable onPress={() => finish(item, 'used')} disabled={busy} accessibilityRole="button" hitSlop={6}>
                <Text style={{ color: C.primary, fontWeight: '600' }}>{t('trip.gaveAway')}</Text>
              </Pressable>
            )}
            {(group === 'giveAway' || group === 'pastDate') && (
              <Pressable onPress={() => finish(item, 'tossed')} disabled={busy} accessibilityRole="button" hitSlop={6}>
                <Text style={{ color: C.muted, fontWeight: '600' }}>{t('trip.tossed')}</Text>
              </Pressable>
            )}
          </Row>
        )}
      </View>
    );
  };

  const groupCard = (g: TripGroup) => {
    const list = plan.groups[g];
    if (!list.length) return null;
    if (g === 'fine') {
      return (
        <Card key={g}>
          <Row style={{ justifyContent: 'space-between' }}>
            <H2>{`${t('trip.groups.fine')} (${list.length})`}</H2>
            <Pressable onPress={() => setShowFine(!showFine)} accessibilityRole="button" hitSlop={6}>
              <Text style={{ color: C.primary, fontWeight: '600' }}>{showFine ? t('trip.hide') : t('trip.show')}</Text>
            </Pressable>
          </Row>
          <Muted>{t('trip.hints.fine')}</Muted>
          {showFine && list.map(row)}
        </Card>
      );
    }
    return (
      <Card key={g} style={g === 'pastDate' ? { backgroundColor: C.warnSoft, borderColor: C.warnBorder } : undefined}>
        <H2>{t(`trip.groups.${g}` as const)}</H2>
        <Muted>{t(`trip.hints.${g}` as const)}</Muted>
        {list.map(row)}
        {COOK_WITH.includes(g) && list.length > 1 && <Button kind="secondary" label={t('trip.recipesAll')} onPress={() => cookWith(list.map((e) => e.item))} />}
        {g === 'freeze' && list.length > 1 && <Button kind="secondary" label={t('trip.freezeAll')} onPress={() => freeze(list.map((e) => e.item))} busy={busy} />}
      </Card>
    );
  };

  async function addShopping() {
    const n = await repo.addToShopping(db, plan.shopping.map((name) => ({ name, reason: t('trip.shoppingReason') })));
    setShopNote(n ? t('plan.shopping.added', { count: n }) : t('plan.shopping.already'));
    await refresh();
  }

  return (
    <Page title={t('trip.title')} maxWidth={820}>
      <Muted>{t('trip.intro')}</Muted>

      <Card>
        <H2>{t('trip.leaveWhen')}</H2>
        <Row>
          {leaveChoices.map((d) => (
            <Chip key={d} label={leaveLabel(d)} active={leave === d} onPress={() => setLeave(d)} />
          ))}
        </Row>
        <Row style={{ alignItems: 'center' }}>
          <Muted>{t('trip.otherDay')}</Muted>
          <DateField value={leave} onChange={setLeave} min={today} max={addDays(today, MAX_LEAVE_AHEAD)} label={t('trip.leaveDate')} />
        </Row>
        <H2>{t('trip.backWhen')}</H2>
        <DateField
          value={trip.back}
          onChange={(back) => setNights(Math.max(1, Math.min(MAX_NIGHTS, tripNights({ leave, back }))))}
          min={addDays(leave, 1)}
          max={addDays(leave, MAX_NIGHTS)}
          label={t('trip.backDate')}
        />
        <Row style={{ alignItems: 'center' }}>
          <Chip label="−" onPress={() => setNights(Math.max(1, nights - 1))} />
          <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, minWidth: 90, textAlign: 'center' }} accessibilityLiveRegion="polite">
            {t('trip.nights', { count: nights })}
          </Text>
          <Chip label="+" onPress={() => setNights(Math.min(MAX_NIGHTS, nights + 1))} />
        </Row>
        <Row>
          {!isSaved && <Button label={t('trip.save')} onPress={save} />}
          {saved && tripCurrent(saved) && <Button kind="secondary" label={t('trip.clear')} onPress={clear} />}
        </Row>
        {note ? <Text style={{ color: C.primary, fontWeight: '600' }}>{note}</Text> : null}
      </Card>

      <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primarySoft }}>
        <Text style={{ fontSize: 16, color: C.text, fontWeight: '600' }}>
          {underway ? t('trip.away', { date: tripDay(trip.back) }) : t('trip.backOn', { date: tripDay(trip.back) })}
        </Text>
        <Text style={{ color: C.text }}>{todo ? t('trip.atRisk', { count: todo }) : t('trip.allFine')}</Text>
      </Card>

      {plan.meals.some((d) => d.recipeId) && (
        <Card>
          <H2>{t('trip.dinnersTitle')}</H2>
          <Muted>{t('trip.dinnersHint')}</Muted>
          {plan.meals.map((d) =>
            d.recipeId ? (
              <Link key={d.date} href={{ pathname: '/recipe/[id]', params: { id: d.recipeId } }} asChild>
                <Pressable accessibilityRole="link" style={{ gap: 2, paddingVertical: 4 }}>
                  <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                    <Text style={{ fontSize: 15, color: C.text, fontWeight: '600', flexShrink: 1 }}>{d.title}</Text>
                    <Muted>{leaveLabel(d.date)}</Muted>
                  </Row>
                  {d.usesExpiring.length > 0 && <Muted>{t('trip.usesUp', { foods: joinList(d.usesExpiring) })}</Muted>}
                  {d.missing.length > 0 && <Muted>{t('trip.needBuy', { foods: joinList(d.missing) })}</Muted>}
                </Pressable>
              </Link>
            ) : (
              <Row key={d.date} style={{ justifyContent: 'space-between' }}>
                <Muted>{t('trip.noDinner')}</Muted>
                <Muted>{leaveLabel(d.date)}</Muted>
              </Row>
            ),
          )}
          {plan.shopping.length > 0 && (
            <>
              <Muted>{t('trip.toBuy', { foods: joinList(plan.shopping) })}</Muted>
              <Button kind="secondary" label={t('plan.shopping.addToList')} onPress={addShopping} />
            </>
          )}
          {shopNote ? (
            <Row>
              <Text style={{ color: C.primary, fontWeight: '600' }}>{shopNote}</Text>
              <Link href="/list" asChild>
                <Pressable accessibilityRole="link" hitSlop={6}>
                  <Text style={{ color: C.primary, fontWeight: '600', textDecorationLine: 'underline' }}>{t('trip.seeList')}</Text>
                </Pressable>
              </Link>
            </Row>
          ) : null}
        </Card>
      )}

      {TRIP_GROUPS.map(groupCard)}
    </Page>
  );
}
