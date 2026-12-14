// "Plan": dinners for the coming week from what you have, using what expires first.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { planWeek, type PlannedDay, type WeekPlan } from '../../domain/weekPlan';
import { afterPaint } from '../../lib/afterPaint';
import { recipeTypeLabel, type RecipeTypeId } from '../../domain/recipeTypes';
import { RecipeTypePicker } from '../../components/RecipeTypePicker';
import { MadeWithPicker } from '../../components/MadeWithPicker';
import { RecipeSearch } from '../../components/RecipeSearch';
import { gearCounts } from '../../domain/search';
import { gearLabel } from '../../domain/equipment';
import { BudgetBar } from '../../components/BudgetBar';
import { addDays, daysUntil, toISODate } from '../../domain/shelfLife';
import * as repo from '../../db/repo';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../../components/ui';
import { Columns, Grid, Page, Segmented, useMainColumns, useWide } from '../../components/layout';
import { CookPicker } from '../../components/CookPicker';
import { useMealCooks } from '../../components/useMealCooks';
import { weekdayShort } from '../../domain/planReminder';
import { t } from '../../i18n';
import { useT } from '../../i18n/LanguageProvider';

function dayLabel(date: string): string {
  const today = toISODate(new Date());
  if (date === today) return t('common.tonight');
  if (date === addDays(today, 1)) return t('common.tomorrow');
  const d = new Date(`${date}T12:00:00`);
  return t('plan.week.dayDate', { day: weekdayShort(d.getDay()), month: d.getMonth() + 1, date: d.getDate() });
}

/** "high protein, made with an air fryer" / "pasta & noodles / made with a slow cooker". */
function kindsText(types: RecipeTypeId[], gear: string[], sep = ', '): string {
  return [...types.map((id) => recipeTypeLabel(id).toLowerCase()), ...gear.map((id) => t('plan.week.madeWith', { tool: gearLabel(id) }))].join(sep);
}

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
      <Chip label={t('plan.week.treat')} active={value} onPress={() => onChange(!value)} />
      <Muted>{t('plan.week.treatHint')}</Muted>
    </Row>
  );
}

export default function PlanScreen() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { items, allRecipes, bankVersions, planningProfile, tasteRatings: ratings, refresh, ready } = useAppData();
  const [state, setState] = useState<repo.WeekPlanState | null | undefined>(undefined);
  const [canBuy, setCanBuy] = useState(1);
  const [maxMinutes, setMaxMinutes] = useState<number | undefined>(45);
  const [types, setTypes] = useState<RecipeTypeId[]>([]);
  // "Made with": dinners that use any of these appliances.
  const [gear, setGear] = useState<string[]>([]);
  const [breakfastNight, setBreakfastNight] = useState(false);
  const [treat, setTreat] = useState(false);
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
    repo.getWeekPlan(db).then(setState);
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

  /** Fill every open night of a plan and lock the choices in. */
  const fill = useCallback(
    (s: repo.WeekPlanState, avoid: string[] = []) => {
      const plan = planWeek(allRecipes, items, planningProfile, ratings, { ...s, avoid, versions: bankVersions }, new Date(`${s.start}T12:00:00`));
      const fixed = { ...s.fixed };
      for (const d of plan.days) if (d.recipeId) fixed[d.date] = d.recipeId;
      return { ...s, fixed, treatId: plan.treat?.recipeId, treatOn: plan.treat?.date };
    },
    [allRecipes, bankVersions, items, planningProfile, ratings],
  );

  // The plan as it stands with today's food: dinners are locked, needs and expiry are live.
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

  const upcoming = view?.days.filter((d) => d.date >= today) ?? [];
  const outdated = !!state && addDays(state.start, state.days - 1) < today;

  const makePlan = () =>
    run(async () => {
      await save(fill({ start: today, days: 7, canBuy, maxMinutes, types, gear, skip: [], fixed: {}, breakfastNight, treat }));
      setNote(undefined);
    });

  const swap = (day: PlannedDay) =>
    run(async () => {
      if (!state) return;
      const fixed = { ...state.fixed };
      delete fixed[day.date];
      const next = fill({ ...state, fixed }, day.recipeId ? [day.recipeId] : []);
      if (!next.fixed[day.date]) setNote(t('plan.week.noOtherDinner'));
      await save(next);
    });

  const toggleNightOff = (day: PlannedDay) =>
    run(async () => {
      if (!state) return;
      const off = state.skip.includes(day.date);
      const fixed = { ...state.fixed };
      delete fixed[day.date];
      const base = { ...state, fixed, skip: off ? state.skip.filter((d) => d !== day.date) : [...state.skip, day.date] };
      await save(off ? fill(base) : base);
    });

  /** Another dessert for the weekly treat. With none to swap in, the one you have stays. */
  const swapTreat = () =>
    run(async () => {
      if (!state) return;
      const next = fill({ ...state, treatId: undefined, treatOn: undefined }, state.treatId ? [state.treatId] : []);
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
      const fixed = Object.fromEntries(Object.entries(state.fixed).filter(([date]) => date < today));
      // The treat stays put unless it's the treat being turned on or off.
      const keepTreat = !('treat' in change);
      const next = { ...state, ...change, fixed, treatId: keepTreat ? state.treatId : undefined, treatOn: keepTreat ? state.treatOn : undefined };
      await save(fill(next));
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

  async function rotateCooks() {
    if (!state) return;
    const nights = upcoming.map((d) => ({ date: d.date, recipeId: d.recipeId, title: d.title, off: state.skip.includes(d.date) }));
    const n = await cooks.rotate(nights);
    setNote(n ? t('plan.week.sharedOut', { count: n }) : t('plan.week.allHaveCook'));
  }

  async function addShopping() {
    if (!view) return;
    const n = await repo.addToShopping(db, view.shopping.map((name) => ({ name, reason: t('plan.week.shoppingReason') })));
    setNote(n ? t('plan.shopping.added', { count: n }) : t('plan.shopping.already'));
    await refresh();
  }

  if (!ready || state === undefined) return <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} />;

  if (!state || outdated) {
    return (
      <Page title={t('plan.week.title')} subtitle={t('plan.week.startSubtitle')} maxWidth={820}>
        <Card style={wide ? { padding: 24, gap: 12 } : undefined}>
          <H2>{t('plan.week.startHeading')}</H2>
          <Muted>{t('plan.week.startBody')}</Muted>
          <Segmented
            label={t('plan.week.willingToBuy')}
            options={[0, 1, 2, 3].map((n) => ({ label: n === 0 ? t('plan.shopping.nothing') : t('plan.shopping.upTo', { count: n }), value: n }))}
            value={canBuy}
            onChange={setCanBuy}
          />
          <Segmented
            label={t('plan.week.timeLimit')}
            options={([30, 45, 60, undefined] as (number | undefined)[]).map((m) => ({ label: m ? t('common.minutes', { count: m }) : t('plan.week.anyTime'), value: m }))}
            value={maxMinutes}
            onChange={setMaxMinutes}
          />
          <RecipeTypePicker label={t('plan.week.kinds')} value={types} onChange={setTypes} meal="dinner" hideMeals />
          <BreakfastNightChip value={breakfastNight} onChange={setBreakfastNight} />
          <TreatChip value={treat} onChange={setTreat} />
          <MadeWithPicker value={gear} onChange={setGear} counts={gearChoices} />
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

  const dayCards = upcoming.flatMap((d) => {
        const off = state.skip.includes(d.date);
        const card = (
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
        return treatCard && treatDay?.date === d.date ? [card, treatCard] : [card];
  });

  const sideCol = (
    <>
      <Card>
        <RecipeTypePicker label={t('plan.week.kinds')} value={state.types ?? []} onChange={changeTypes} meal="dinner" hideMeals />
        <BreakfastNightChip value={!!state.breakfastNight} onChange={changeBreakfastNight} />
        <TreatChip value={!!state.treat} onChange={changeTreat} />
        <MadeWithPicker value={state.gear ?? []} onChange={changeGear} counts={gearChoices} />
        <Muted>{t('plan.week.changingReplans')}</Muted>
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
      {cooks.options.length > 1 && upcoming.some((d) => d.recipeId && !state.skip.includes(d.date)) && (
        <Card>
          <H2>{t('plan.week.whosCooking')}</H2>
          <Muted>{t('plan.week.whosCookingBody')}</Muted>
          <Button label={t('plan.week.rotateCooks')} kind="secondary" onPress={rotateCooks} />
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
    <Page title={t('plan.week.title')} subtitle={t('plan.week.viewSubtitle')}>
      <Columns main={main} side={sideCol} sideWidth={320} />
    </Page>
  );
}
