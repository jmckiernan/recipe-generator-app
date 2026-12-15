// "Plan": dinners for the coming week from what you have, using what expires first.
// Breakfast and lunch can be planned too (Meals: Breakfast · Lunch · Dinner): each day
// breakfast first, and "Leftovers for lunch" makes a lunch of last night's dinner.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from '../../db/context';
import { useAppData } from '../../state';
import {
  DAYTIME_MEALS,
  MEAL_MINUTES,
  everyMealTypes,
  makesLeftovers,
  planMeals,
  planWeek,
  reopenAhead,
  setMealOn,
  slotsOf,
  withSlots,
  type PlannedDay,
  type WeekPlan,
  type WeekPlanOptions,
} from '../../domain/weekPlan';
import { afterPaint } from '../../lib/afterPaint';
import { DAY_MEALS, recipeTypeLabel, type DayMeal, type RecipeTypeId } from '../../domain/recipeTypes';
import type { PlanNight } from '../../domain/mealCooks';
import { batchesFor } from '../../domain/household';
import { RecipeTypePicker } from '../../components/RecipeTypePicker';
import { MadeWithPicker } from '../../components/MadeWithPicker';
import { countUse } from '../../sync/featureUse';
import { RecipeSearch } from '../../components/RecipeSearch';
import { gearCounts } from '../../domain/search';
import { gearLabel } from '../../domain/equipment';
import { BudgetBar } from '../../components/BudgetBar';
import { addDays, daysUntil, toISODate } from '../../domain/shelfLife';
import * as repo from '../../db/repo';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../../components/ui';
import { Columns, Grid, Page, Segmented, useMainColumns, useWide } from '../../components/layout';
import { AnnouncementBanner } from '../../components/AnnouncementBanner';
import { CookPicker } from '../../components/CookPicker';
import { useMealCooks } from '../../components/useMealCooks';
import { weekdayShort } from '../../domain/planReminder';
import { joinList, t, type TKey } from '../../i18n';
import { useT } from '../../i18n/LanguageProvider';

const MEAL_LABEL: Record<DayMeal, TKey> = { breakfast: 'common.breakfast', lunch: 'common.lunch', dinner: 'common.dinner' };

/** "Tonight" for a dinner plan, "Today" once it has breakfast or lunch too. */
function dayLabel(date: string, meals = false): string {
  const today = toISODate(new Date());
  if (date === today) return meals ? t('common.today') : t('common.tonight');
  if (date === addDays(today, 1)) return t('common.tomorrow');
  const d = new Date(`${date}T12:00:00`);
  return t('plan.week.dayDate', { day: weekdayShort(d.getDay()), month: d.getMonth() + 1, date: d.getDate() });
}

/** "high protein, made with an air fryer" / "pasta & noodles / made with a slow cooker". */
function kindsText(types: RecipeTypeId[], gear: string[], sep = ', '): string {
  return [...types.map((id) => recipeTypeLabel(id).toLowerCase()), ...gear.map((id) => t('plan.week.madeWith', { tool: gearLabel(id) }))].join(sep);
}

/** "Breakfasts take up to 25 minutes and lunches up to 30." for the meals planned. */
function mealTimesText(meals: DayMeal[]): string | null {
  const b = meals.includes('breakfast');
  const l = meals.includes('lunch');
  if (b && l) return t('plan.week.mealTimes', { breakfast: MEAL_MINUTES.breakfast, lunch: MEAL_MINUTES.lunch });
  if (b) return t('plan.week.breakfastTime', { minutes: MEAL_MINUTES.breakfast });
  if (l) return t('plan.week.lunchTime', { minutes: MEAL_MINUTES.lunch });
  return null;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** "Breakfast for dinner": a chip that lets the plan have one breakfast night. */
function BreakfastNightChip({ value, onChange }: { value: boolean; onChange: (next: boolean) => void }) {
  return (
    <Row>
      <Chip label={t('plan.week.breakfastNight')} active={value} onPress={() => onChange(!value)} />
      <Muted>{t('plan.week.breakfastNightHint')}</Muted>
    </Row>
  );
}

/** "Weekly treat": a chip that adds one dessert or bake to the week. */
function TreatChip({ value, onChange }: { value: boolean; onChange: (next: boolean) => void }) {
  return (
    <Row>
      <Chip
        label={t('plan.week.treat')}
        active={value}
        onPress={() => {
          if (!value) countUse('week_treat');
          onChange(!value);
        }}
      />
      <Muted>{t('plan.week.treatHint')}</Muted>
    </Row>
  );
}

/** Meals: Breakfast · Lunch · Dinner, any of them; the last one on stays on. */
function MealChips({ value, onChange }: { value: DayMeal[]; onChange: (meal: DayMeal, on: boolean) => void }) {
  const C = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t('plan.week.meals')}</Text>
      <Row style={{ gap: 6 }}>
        {DAY_MEALS.map((m) => {
          const on = value.includes(m);
          return <Chip key={m} label={t(MEAL_LABEL[m])} active={on} onPress={() => (on && value.length === 1 ? undefined : onChange(m, !on))} />;
        })}
      </Row>
    </View>
  );
}

/** "Leftovers for lunch": dinner cooked double, the rest for the next day's lunch. */
function LeftoverLunchChip({ value, onChange }: { value: boolean; onChange: (next: boolean) => void }) {
  return (
    <Row>
      <Chip label={t('plan.week.leftoverLunch')} active={value} onPress={() => onChange(!value)} />
      <Muted>{t('plan.week.leftoverLunchHint')}</Muted>
    </Row>
  );
}

export default function PlanScreen() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { items, allRecipes, bankVersions, planningProfile, tasteRatings: ratings, refresh, ready, findRecipe } = useAppData();
  const [state, setState] = useState<repo.WeekPlanState | null | undefined>(undefined);
  const [canBuy, setCanBuy] = useState(1);
  const [maxMinutes, setMaxMinutes] = useState<number | undefined>(45);
  const [types, setTypes] = useState<RecipeTypeId[]>([]);
  // "Made with": dinners that use any of these appliances.
  const [gear, setGear] = useState<string[]>([]);
  const [breakfastNight, setBreakfastNight] = useState(false);
  const [treat, setTreat] = useState(false);
  // Meals to plan each day, and leftovers for lunch: a new week starts with the last one's.
  const [startMeals, setStartMeals] = useState<DayMeal[]>(['dinner']);
  const [startLeftovers, setStartLeftovers] = useState(false);
  const [note, setNote] = useState<string>();
  // Planning runs after the screen has drawn, so taps stay responsive and
  // "Planning your week…" shows instead of a frozen screen.
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // The plan worked out for `state` (see below).
  const [planned, setPlanned] = useState<{ for: repo.WeekPlanState; plan: WeekPlan } | null>(null);
  const today = toISODate(new Date());
  const wide = useWide();
  const planCols = useMainColumns(320, 260);
  const cooks = useMealCooks();
  // Appliances the dinners in your recipes use, most first.
  const gearChoices = useMemo(() => gearCounts(allRecipes.filter((r) => r.kind === 'recipe')), [allRecipes]);

  useEffect(() => {
    repo.getWeekPlan(db).then((s) => {
      setState(s);
      if (s) {
        setStartMeals(planMeals(s));
        setStartLeftovers(!!s.leftoverLunch);
      }
    });
  }, [db]);

  const save = useCallback(
    async (next: repo.WeekPlanState | null) => {
      // Starting over: don't show the old plan while the new one is made.
      if (!next) setPlanned(null);
      setState(next);
      await repo.saveWeekPlan(db, next);
    },
    [db],
  );

  /** Fill every open meal of a plan and lock the choices in. Leftovers lunches stay open: they follow the dinner. */
  const fill = useCallback(
    (s: repo.WeekPlanState, avoid: string[] = [], once: Pick<WeekPlanOptions, 'cookLunch'> = {}) => {
      const plan = planWeek(allRecipes, items, planningProfile, ratings, { ...s, ...once, avoid, versions: bankVersions }, new Date(`${s.start}T12:00:00`));
      let next = s;
      for (const [meal, list] of [['dinner', plan.days], ['breakfast', plan.breakfasts], ['lunch', plan.lunches]] as const) {
        if (!list) continue;
        const slots = slotsOf(next, meal);
        const fixed = { ...slots.fixed };
        for (const d of list) if (d.recipeId) fixed[d.date] = d.recipeId;
        next = withSlots(next, meal, { ...slots, fixed });
      }
      return { state: { ...next, treatId: plan.treat?.recipeId, treatOn: plan.treat?.date }, plan };
    },
    [allRecipes, bankVersions, items, planningProfile, ratings],
  );

  // The plan as it stands with today's food: meals are locked, needs and expiry are live.
  // Worked out after the screen draws; until then the last one shows (or "Planning your week…").
  useEffect(() => {
    if (!state) return;
    let cancelled = false;
    afterPaint().then(() => {
      if (cancelled) return;
      const plan = planWeek(allRecipes, items, planningProfile, ratings, { ...state, versions: bankVersions }, new Date(`${state.start}T12:00:00`));
      setPlanned({ for: state, plan });
    });
    return () => {
      cancelled = true;
    };
  }, [state, allRecipes, bankVersions, items, planningProfile, ratings]);
  const view = state ? (planned?.plan ?? null) : null;
  const planning = busy || (!!state && planned?.for !== state);

  /** Run a planning action after "Planning your week…" has drawn. One at a time. */
  const run = useCallback(async (work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await afterPaint();
      await work();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  const meals = state ? planMeals(state) : startMeals;
  // Breakfast or lunch planned too: the screen talks about meals, not dinners.
  const daytime = meals.some((m) => m !== 'dinner');
  const dinnerOn = meals.includes('dinner');
  const listOf = (meal: DayMeal): PlannedDay[] => (meal === 'dinner' ? view?.days : meal === 'breakfast' ? view?.breakfasts : view?.lunches) ?? [];
  const outdated = !!state && addDays(state.start, state.days - 1) < today;

  /** Lunches that are now leftovers have nothing to cook, so no cook either; nor do meals turned off. */
  const settleCooks = (plan: WeekPlan, off: { date: string; meal: DayMeal }[] = []) =>
    cooks.clearCooks([...off, ...(plan.lunches ?? []).filter((p) => p.leftoversOf && p.date >= today).map((p) => ({ date: p.date, meal: 'lunch' as const }))]);

  const makePlan = () =>
    run(async () => {
      const withMeals = startMeals.some((m) => m !== 'dinner');
      const leftovers = startLeftovers && startMeals.includes('lunch') && startMeals.includes('dinner');
      const { state: next, plan } = fill({
        start: today,
        days: 7,
        canBuy,
        maxMinutes,
        types,
        gear,
        skip: [],
        fixed: {},
        breakfastNight,
        treat,
        ...(withMeals ? { meals: startMeals } : {}),
        ...(leftovers ? { leftoverLunch: true } : {}),
      });
      await save(next);
      await settleCooks(plan);
      setNote(undefined);
    });

  const swap = (day: PlannedDay) =>
    run(async () => {
      if (!state) return;
      const fixed = { ...state.fixed };
      delete fixed[day.date];
      const { state: next, plan } = fill({ ...state, fixed }, day.recipeId ? [day.recipeId] : []);
      if (!next.fixed[day.date]) setNote(t('plan.week.noOtherDinner'));
      await save(next);
      await settleCooks(plan);
    });

  const toggleNightOff = (day: PlannedDay) =>
    run(async () => {
      if (!state) return;
      const off = state.skip.includes(day.date);
      const fixed = { ...state.fixed };
      delete fixed[day.date];
      const base = { ...state, fixed, skip: off ? state.skip.filter((d) => d !== day.date) : [...state.skip, day.date] };
      // With lunch planned, the next day's lunch can change too (no leftovers from a night off).
      if (!off && !daytime) return save(base);
      const { state: next, plan } = fill(base);
      await save(next);
      await settleCooks(plan);
    });

  /** Another breakfast or lunch that day. Swapping a lunch keeps it a cooked one, even a leftovers lunch. */
  const swapMeal = (meal: 'breakfast' | 'lunch', p: PlannedDay) =>
    run(async () => {
      if (!state) return;
      const slots = slotsOf(state, meal);
      const fixed = { ...slots.fixed };
      delete fixed[p.date];
      const { state: next, plan } = fill(withSlots(state, meal, { ...slots, fixed }), p.recipeId ? [p.recipeId] : [], meal === 'lunch' ? { cookLunch: [p.date] } : {});
      if (!slotsOf(next, meal).fixed[p.date]) setNote(t(meal === 'breakfast' ? 'plan.week.noOtherBreakfast' : 'plan.week.noOtherLunch'));
      await save(next);
      await settleCooks(plan);
    });

  const toggleMealOff = (meal: 'breakfast' | 'lunch', p: PlannedDay) =>
    run(async () => {
      if (!state) return;
      const slots = slotsOf(state, meal);
      const off = slots.skip.includes(p.date);
      const fixed = { ...slots.fixed };
      delete fixed[p.date];
      const skip = off ? slots.skip.filter((d) => d !== p.date) : [...slots.skip, p.date];
      const { state: next, plan } = fill(withSlots(state, meal, { fixed, skip }));
      await save(next);
      await settleCooks(plan);
    });

  /** A cooked lunch back to last night's leftovers. */
  const leftoversInstead = (p: PlannedDay) =>
    run(async () => {
      if (!state) return;
      const slots = slotsOf(state, 'lunch');
      const fixed = { ...slots.fixed };
      delete fixed[p.date];
      const { state: next, plan } = fill(withSlots(state, 'lunch', { ...slots, fixed }));
      await save(next);
      await settleCooks(plan);
    });

  /** Plan a meal from today on, or stop planning it (its cooks go too). */
  const toggleMeal = (meal: DayMeal, on: boolean) =>
    run(async () => {
      if (!state) return;
      const { state: next, plan } = fill(setMealOn(state, meal, on, today));
      await save(next);
      const ahead = Array.from({ length: state.days }, (_, d) => addDays(state.start, d)).filter((date) => date >= today);
      await settleCooks(plan, on ? [] : ahead.map((date) => ({ date, meal })));
      setNote(undefined);
    });

  const toggleLeftovers = (on: boolean) =>
    run(async () => {
      if (!state) return;
      const { state: next, plan } = fill(reopenAhead({ ...state, leftoverLunch: on }, ['lunch'], today));
      await save(next);
      await settleCooks(plan);
      setNote(t('plan.week.replannedMeals'));
    });

  /** Another dessert for the weekly treat. With none to swap in, the one you have stays. */
  const swapTreat = () =>
    run(async () => {
      if (!state) return;
      const { state: next } = fill({ ...state, treatId: undefined, treatOn: undefined }, state.treatId ? [state.treatId] : []);
      if (!next.treatId) {
        setNote(t('plan.week.noOtherTreat'));
        return;
      }
      await save(next);
    });

  /** New dinner kinds, gear, breakfast night or treat: keep past nights, re-plan the nights ahead. */
  const replanFor = (change: Pick<repo.WeekPlanState, 'types' | 'gear' | 'breakfastNight' | 'treat'>) =>
    run(async () => {
      if (!state) return;
      // Breakfasts and lunches follow only the kinds for every meal (high protein, vegetarian, light).
      const daytimeToo = change.types !== undefined && !sameIds(everyMealTypes(change.types), everyMealTypes(state.types));
      const reopen = planMeals(state).filter((m) => m === 'dinner' || (daytimeToo && DAYTIME_MEALS.includes(m)));
      // The treat stays put unless it's the treat being turned on or off.
      const keepTreat = !('treat' in change);
      const changed = { ...state, ...change, treatId: keepTreat ? state.treatId : undefined, treatOn: keepTreat ? state.treatOn : undefined };
      const { state: next, plan } = fill(reopenAhead(changed, reopen, today));
      await save(next);
      await settleCooks(plan);
      const kinds = [
        kindsText(next.types ?? [], next.gear ?? []),
        next.breakfastNight ? t('plan.week.breakfastNight').toLowerCase() : '',
        next.treat ? t('plan.week.treatName') : '',
      ]
        .filter(Boolean)
        .join(', ');
      setNote(t('plan.week.replannedFor', { kinds: kinds || t('plan.week.anyKind') }));
    });
  const changeTypes = (types: RecipeTypeId[]) => replanFor({ types });
  const changeGear = (gear: string[]) => replanFor({ gear });
  const changeBreakfastNight = (breakfastNight: boolean) => replanFor({ breakfastNight });
  const changeTreat = (treat: boolean) => replanFor({ treat });

  /** Every meal still to cook: not past, not off, not leftovers. */
  const toCook: PlanNight[] = state
    ? meals.flatMap((meal) => {
        const skip = slotsOf(state, meal).skip;
        return listOf(meal)
          .filter((p) => p.date >= today)
          .map((p) => ({ date: p.date, meal, recipeId: p.recipeId, title: p.title, off: skip.includes(p.date) }));
      })
    : [];

  async function rotateCooks() {
    if (!state) return;
    const n = await cooks.rotate(toCook);
    setNote(
      n
        ? t(daytime ? 'plan.week.sharedOutMeals' : 'plan.week.sharedOut', { count: n })
        : t(daytime ? 'plan.week.allHaveCookMeals' : 'plan.week.allHaveCook'),
    );
  }

  async function addShopping() {
    if (!view) return;
    const reason = t(daytime ? 'plan.week.shoppingReasonMeals' : 'plan.week.shoppingReason');
    const n = await repo.addToShopping(db, view.shopping.map((name) => ({ name, reason })));
    setNote(n ? t('plan.shopping.added', { count: n }) : t('plan.shopping.already'));
    await refresh();
  }

  if (!ready || state === undefined) return <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />;

  if (!state || outdated) {
    const startDaytime = startMeals.some((m) => m !== 'dinner');
    const startDinner = startMeals.includes('dinner');
    const times = mealTimesText(startMeals);
    return (
      <Page title={t('plan.week.title')} subtitle={startDaytime ? t('plan.week.startSubtitleMeals') : t('plan.week.startSubtitle')} maxWidth={820}>
        <AnnouncementBanner />
        <Card style={wide ? { padding: 24, gap: 12 } : undefined}>
          <H2>{startDaytime ? t('plan.week.startHeadingMeals') : t('plan.week.startHeading')}</H2>
          <Muted>
            {startDaytime
              ? t('plan.week.startBodyMeals', { meals: joinList(startMeals.map((m) => t(MEAL_LABEL[m]).toLowerCase())) })
              : t('plan.week.startBody')}
          </Muted>
          <MealChips value={startMeals} onChange={(meal, on) => setStartMeals((ms) => DAY_MEALS.filter((m) => (m === meal ? on : ms.includes(m))))} />
          {startMeals.includes('lunch') && startDinner && <LeftoverLunchChip value={startLeftovers} onChange={setStartLeftovers} />}
          <Segmented
            label={startDaytime ? t('plan.week.willingToBuyMeal') : t('plan.week.willingToBuy')}
            options={[0, 1, 2, 3].map((n) => ({ label: n === 0 ? t('plan.shopping.nothing') : t('plan.shopping.upTo', { count: n }), value: n }))}
            value={canBuy}
            onChange={setCanBuy}
          />
          {startDinner && (
            <Segmented
              label={t('plan.week.timeLimit')}
              options={([30, 45, 60, undefined] as (number | undefined)[]).map((m) => ({ label: m ? t('common.minutes', { count: m }) : t('plan.week.anyTime'), value: m }))}
              value={maxMinutes}
              onChange={setMaxMinutes}
            />
          )}
          {times && <Muted>{times}</Muted>}
          <RecipeTypePicker label={startDaytime ? t('plan.week.kindsMeals') : t('plan.week.kinds')} value={types} onChange={setTypes} meal="dinner" hideMeals />
          {startDaytime && startDinner && <Muted>{t('plan.week.kindsMealsHint')}</Muted>}
          {startDinner && <BreakfastNightChip value={breakfastNight} onChange={setBreakfastNight} />}
          <TreatChip value={treat} onChange={setTreat} />
          {startDinner && <MadeWithPicker value={gear} onChange={setGear} counts={gearChoices} />}
          <Button label={busy ? t('plan.week.planning') : t('plan.week.planMyWeek')} onPress={makePlan} disabled={items.length === 0 || busy} />
          {items.length === 0 && <Muted>{t('plan.week.addFoodFirst')}</Muted>}
        </Card>
        <Card>
          <H2>{t('library.search.title')}</H2>
          <RecipeSearch testID="plan-search" />
        </Card>
      </Page>
    );
  }

  // The week's treat: next to its day's dinner, until its day has passed.
  const treatDay = view?.treat;
  const noTreatCard =
    state.treat && view && !treatDay ? (
      <Card>
        <H2>{t('plan.week.treat')}</H2>
        <Muted>{t('plan.week.noTreat')}</Muted>
      </Card>
    ) : null;
  const treatCard =
    !state.treat || !treatDay || treatDay.date < today ? null : (
      <Card key="treat" style={planCols > 1 ? { flex: 1 } : undefined}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase' }}>
          {t('plan.week.treatTitle', { day: dayLabel(treatDay.date) })}
        </Text>
        {treatDay.recipeId && (
          <Link href={{ pathname: '/recipe/[id]', params: { id: treatDay.recipeId } }} asChild>
            <Pressable>
              <Text style={{ fontSize: 17, fontWeight: '600', color: C.text }}>{treatDay.title}</Text>
            </Pressable>
          </Link>
        )}
        {treatDay.usesExpiring.length > 0 && (
          <Text style={{ color: C.warn, fontSize: 14 }}>{t('plan.week.usesUp', { foods: treatDay.usesExpiring.join(', ') })}</Text>
        )}
        {treatDay.missing.length > 0 && <Muted>{t('plan.week.need', { foods: treatDay.missing.join(', ') })}</Muted>}
        <Row>
          <Chip label={t('plan.week.swap')} onPress={swapTreat} />
        </Row>
      </Card>
    );

  /** Dinner only: one dinner a card, as it has always looked. */
  const dinnerCard = (d: PlannedDay) => {
    const off = state.skip.includes(d.date);
    return (
      <Card key={d.date} style={planCols > 1 ? { flex: 1 } : undefined}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: d.date === today ? C.primary : C.muted, textTransform: 'uppercase' }}>
            {dayLabel(d.date)}
          </Text>
          {d.minutes !== undefined && <Muted>{t('common.minutes', { count: d.minutes })}</Muted>}
        </Row>
        {off ? (
          <Text style={{ fontSize: 16, color: C.muted }}>{t('plan.week.nightOff')}</Text>
        ) : d.recipeId ? (
          <Link href={{ pathname: '/recipe/[id]', params: { id: d.recipeId } }} asChild>
            <Pressable>
              <Text style={{ fontSize: 17, fontWeight: '600', color: C.text }}>{d.title}</Text>
            </Pressable>
          </Link>
        ) : (
          <Text style={{ fontSize: 16, color: C.muted }}>{d.reasons[0] ?? t('plan.week.nothingPlanned')}</Text>
        )}
        {!off && d.breakfast && <Muted>{t('plan.week.breakfastNightTag')}</Muted>}
        {!off && d.offType && (state.types?.length || state.gear?.length) ? (
          <Muted>{t('plan.week.notKinds', { kinds: kindsText(state.types ?? [], state.gear ?? [], ' / ') })}</Muted>
        ) : null}
        {!off && d.usesExpiring.length > 0 && (
          <Text style={{ color: C.warn, fontSize: 14 }}>{t('plan.week.usesUp', { foods: d.usesExpiring.join(', ') })}</Text>
        )}
        {!off && d.missing.length > 0 && <Muted>{t('plan.week.need', { foods: d.missing.join(', ') })}</Muted>}
        {!off && d.recipeId && (
          <CookPicker
            cook={cooks.cookOf(d.date)}
            options={cooks.options}
            onPick={(ref) => cooks.setCook({ date: d.date, recipeId: d.recipeId, title: d.title }, ref)}
          />
        )}
        <Row>
          {!off && <Chip label={t('plan.week.swap')} onPress={() => swap(d)} />}
          <Chip label={off ? t('plan.week.planThisNight') : t('plan.week.nightOff')} onPress={() => toggleNightOff(d)} />
        </Row>
      </Card>
    );
  };

  /** One meal of a day, when the plan has breakfast or lunch too. `i`: the day's place in the plan. */
  const mealBlock = (meal: DayMeal, p: PlannedDay, i: number, first: boolean) => {
    const off = slotsOf(state, meal).skip.includes(p.date);
    const leftovers = !off && !!p.leftoversOf;
    const cooked = !off && !!p.recipeId;
    const kinds = meal === 'dinner' ? kindsText(state.types ?? [], state.gear ?? [], ' / ') : kindsText(everyMealTypes(state.types), [], ' / ');
    // A cooked lunch can be last night's leftovers instead, if that dinner keeps.
    const lastNight = i > 0 ? view?.days[i - 1] : undefined;
    const lastNightRecipe = lastNight?.recipeId ? findRecipe(lastNight.recipeId) : undefined;
    const canLeftovers = meal === 'lunch' && cooked && !!state.leftoverLunch && dinnerOn && !!lastNightRecipe && makesLeftovers(lastNightRecipe);
    // Cooked double for tomorrow's lunch: the recipe opens with twice the usual batches.
    const batches = p.extraForLunch && p.recipeId ? Math.min(12, 2 * batchesFor(findRecipe(p.recipeId)?.servings, planningProfile.cookingForServings)) : 1;
    return (
      <View key={meal} style={[{ gap: 6 }, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border, paddingTop: 10 }]}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{t(MEAL_LABEL[meal])}</Text>
          {cooked && p.minutes !== undefined && <Muted>{t('common.minutes', { count: p.minutes })}</Muted>}
        </Row>
        {off ? (
          <Text style={{ fontSize: 16, color: C.muted }}>{meal === 'dinner' ? t('plan.week.nightOff') : t('plan.week.mealSkipped')}</Text>
        ) : leftovers ? (
          <>
            <Text style={{ fontSize: 16, fontWeight: '600', color: C.text }}>{t('plan.week.leftovers', { title: p.title ?? '' })}</Text>
            <Muted>{t('plan.week.leftoversNote')}</Muted>
          </>
        ) : p.recipeId ? (
          <Link
            href={{ pathname: '/recipe/[id]', params: batches > 1 ? { id: p.recipeId, batch: String(batches) } : { id: p.recipeId } }}
            asChild
          >
            <Pressable>
              <Text style={{ fontSize: 16, fontWeight: '600', color: C.text }}>{p.title}</Text>
            </Pressable>
          </Link>
        ) : (
          <Text style={{ fontSize: 16, color: C.muted }}>{p.reasons[0] ?? t('plan.week.nothingPlanned')}</Text>
        )}
        {cooked && p.breakfast && <Muted>{t('plan.week.breakfastNightTag')}</Muted>}
        {cooked && p.extraForLunch && <Text style={{ color: C.primary, fontSize: 14 }}>{t('plan.week.cookDouble')}</Text>}
        {cooked && p.offType && kinds ? <Muted>{t('plan.week.notKinds', { kinds })}</Muted> : null}
        {cooked && p.usesExpiring.length > 0 && (
          <Text style={{ color: C.warn, fontSize: 14 }}>{t('plan.week.usesUp', { foods: p.usesExpiring.join(', ') })}</Text>
        )}
        {cooked && p.missing.length > 0 && <Muted>{t('plan.week.need', { foods: p.missing.join(', ') })}</Muted>}
        {cooked && (
          <CookPicker
            cook={cooks.cookOf(p.date, meal)}
            options={cooks.options}
            onPick={(ref) => cooks.setCook({ date: p.date, meal, recipeId: p.recipeId, title: p.title }, ref)}
          />
        )}
        <Row>
          {!off && <Chip label={t('plan.week.swap')} onPress={() => (meal === 'dinner' ? swap(p) : swapMeal(meal, p))} />}
          {canLeftovers && <Chip label={t('plan.week.useLeftovers')} onPress={() => leftoversInstead(p)} />}
          {meal === 'dinner' ? (
            <Chip label={off ? t('plan.week.planThisNight') : t('plan.week.nightOff')} onPress={() => toggleNightOff(p)} />
          ) : (
            <Chip label={off ? t('plan.week.planThisMeal') : t('plan.week.skipMeal')} onPress={() => toggleMealOff(meal, p)} />
          )}
        </Row>
      </View>
    );
  };

  /** A day with its meals, breakfast first. */
  const mealsCard = (d: PlannedDay, i: number) => {
    const blocks = meals.flatMap((meal) => {
      const p = listOf(meal)[i];
      return p ? [{ meal, p }] : [];
    });
    return (
      <Card key={d.date} style={planCols > 1 ? { flex: 1 } : undefined}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: d.date === today ? C.primary : C.muted, textTransform: 'uppercase' }}>
          {dayLabel(d.date, true)}
        </Text>
        {blocks.map(({ meal, p }, k) => mealBlock(meal, p, i, k === 0))}
      </Card>
    );
  };

  // The week's treat goes next to its day.
  const dayCards = (view?.days ?? []).flatMap((d, i) => {
    if (d.date < today) return [];
    const card = daytime ? mealsCard(d, i) : dinnerCard(d);
    return treatCard && treatDay?.date === d.date ? [card, treatCard] : [card];
  });

  const times = mealTimesText(meals);
  const sideCol = (
    <>
      <Card>
        <MealChips value={meals} onChange={toggleMeal} />
        {meals.includes('lunch') && dinnerOn && <LeftoverLunchChip value={!!state.leftoverLunch} onChange={toggleLeftovers} />}
        {times && <Muted>{times}</Muted>}
        <RecipeTypePicker label={daytime ? t('plan.week.kindsMeals') : t('plan.week.kinds')} value={state.types ?? []} onChange={changeTypes} meal="dinner" hideMeals />
        {daytime && dinnerOn && <Muted>{t('plan.week.kindsMealsHint')}</Muted>}
        {dinnerOn && <BreakfastNightChip value={!!state.breakfastNight} onChange={changeBreakfastNight} />}
        <TreatChip value={!!state.treat} onChange={changeTreat} />
        {dinnerOn && <MadeWithPicker value={state.gear ?? []} onChange={changeGear} counts={gearChoices} />}
        <Muted>{daytime ? t('plan.week.changingReplansMeals') : t('plan.week.changingReplans')}</Muted>
      </Card>
      <Card>
        <H2>{t('library.search.title')}</H2>
        <RecipeSearch testID="plan-search" />
      </Card>
      {view && view.shopping.length > 0 && (
        <Card>
          <H2>{t('plan.week.toBuy')}</H2>
          <Text style={{ color: C.text }}>{view.shopping.join(', ')}</Text>
          <BudgetBar names={view.shopping} />
          <Button label={t('plan.shopping.addToList')} kind="secondary" onPress={addShopping} />
        </Card>
      )}
      {view && view.stillWasted.length > 0 && (
        <Card style={{ backgroundColor: C.warnSoft, borderColor: C.warnBorder }}>
          <H2>{t('plan.week.wontBeUsed')}</H2>
          {view.stillWasted.map((w) => (
            <Text key={w.name + w.expiresAt} style={{ color: C.text }}>
              {t('plan.week.expires', { name: w.name, when: daysUntil(w.expiresAt) <= 0 ? t('plan.week.today') : dayLabel(w.expiresAt).toLowerCase() })}
            </Text>
          ))}
          <Muted>{t('plan.week.freezeTip')}</Muted>
        </Card>
      )}
      {cooks.options.length > 1 && toCook.some((n) => n.recipeId && !n.off) && (
        <Card>
          <H2>{t('plan.week.whosCooking')}</H2>
          <Muted>{daytime ? t('plan.week.whosCookingBodyMeals') : t('plan.week.whosCookingBody')}</Muted>
          <Muted>{t('plan.week.takesTurns')}</Muted>
          <Row>
            {cooks.options.map((o) => {
              const on = cooks.takesTurns(o);
              return <Chip key={o.key} label={o.name} active={on} onPress={() => cooks.setTakesTurns(o, !on)} />;
            })}
          </Row>
          <Button
            label={t('plan.week.rotateCooks')}
            kind="secondary"
            onPress={rotateCooks}
            disabled={!cooks.options.some((o) => cooks.takesTurns(o))}
          />
        </Card>
      )}
      {note && <Text style={{ color: C.primary }}>{note}</Text>}
      <Button label={t('plan.week.replan')} kind="secondary" onPress={() => save(null)} />
    </>
  );

  const planningNote = (
    <Row>
      <ActivityIndicator color={C.primary} />
      <Muted>{t('plan.week.planning')}</Muted>
    </Row>
  );
  // No plan to show yet: a light placeholder. Re-planning: the last plan stays, dimmed, under a note.
  const main = !view ? (
    <Card>{planningNote}</Card>
  ) : (
    <View style={{ gap: 12 }}>
      {planning && planningNote}
      <View style={planning ? { opacity: 0.5, gap: 12 } : { gap: 12 }}>
        <Grid columns={planCols}>{dayCards}</Grid>
        {noTreatCard}
      </View>
    </View>
  );

  return (
    <Page title={t('plan.week.title')} subtitle={daytime ? t('plan.week.viewSubtitleMeals') : t('plan.week.viewSubtitle')}>
      <AnnouncementBanner />
      <Columns main={main} side={sideCol} sideWidth={320} />
    </Page>
  );
}
