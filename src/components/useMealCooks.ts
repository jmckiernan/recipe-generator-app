// Who's cooking: the assignments on this device, the picker's people, and the
// background work (household sync of meal_plan_cooks for dinners and
// meal_plan_daytime_cooks for breakfasts and lunches, and the day-before
// reminders on phones).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { cookListeners, loadCooks, saveCooks, updateCooks } from '../db/mealCooks';
import { getProfile, saveProfile } from '../db/repo';
import {
  cookOptions,
  cookReminderOf,
  desiredCookReminders,
  inRotation,
  optionFor,
  pickForRotation,
  remindsHere,
  rotateCooks,
  rotationCandidates,
  setCook as setCookIn,
  slotKey,
  type CookMap,
  type CookOption,
  type CookRef,
  type PlanNight,
  type ReminderNight,
} from '../domain/mealCooks';
import { planMeals, planWeek, slotsOf } from '../domain/weekPlan';
import type { DayMeal } from '../domain/recipeTypes';
import { toISODate } from '../domain/shelfLife';
import { rescheduleCookReminders } from '../notifications';
import { getSupabase } from '../sync/supabase';
import { cookSyncRunner, cookTable, sessionMemo, supabaseCookRemote, type CookLane, type CookStore } from '../sync/cookSync';
import { useSavedPlan } from './usePlanReminder';
import { useT } from '../i18n/LanguageProvider';

/** Assignments on this device, re-read whenever they change. */
function useCookMap(): CookMap | undefined {
  const db = useSQLiteContext();
  const [map, setMap] = useState<CookMap>();
  useEffect(() => {
    let live = true;
    const load = () =>
      loadCooks(db).then(
        (s) => live && setMap(s.map),
        () => live && setMap({}),
      );
    load();
    cookListeners.add(load);
    return () => {
      live = false;
      cookListeners.delete(load);
    };
  }, [db]);
  return map;
}

export interface MealCooks {
  cooks: CookMap;
  ready: boolean;
  options: CookOption[];
  myUserId?: string;
  /** The picker option for a meal's cook (that night's dinner unless `meal` says otherwise), or null for Anyone. */
  cookOf: (date: string, meal?: DayMeal) => CookOption | null;
  setCook: (night: PlanNight, cook: CookRef | null) => Promise<void>;
  /** Back to Anyone for these meals (a meal turned off, or a lunch that's now leftovers). */
  clearCooks: (slots: { date: string; meal?: DayMeal }[]) => Promise<void>;
  /** Does "Rotate cooks" include this person? Your choice on this device, else everyone but young children. */
  takesTurns: (o: CookOption) => boolean;
  /** Put someone in or out of the rotation (saved on this device). */
  setTakesTurns: (o: CookOption, on: boolean) => Promise<void>;
  /** Spread the week's unassigned meals between those who take turns. Returns how many were assigned. */
  rotate: (nights: PlanNight[]) => Promise<number>;
}

export function useMealCooks(): MealCooks {
  const db = useSQLiteContext();
  const { household, people, profile, refresh } = useAppData();
  const map = useCookMap();
  const picks = profile.cookRotation;
  const myUserId = household.myUserId;
  const inHousehold = !!household.household;
  // "Me" / "Someone" are in the app language: rebuild when it changes.
  const { lang } = useT();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- lang: cookOptions reads the app language
  const options = useMemo(() => cookOptions(inHousehold ? household.members : [], people, myUserId), [inHousehold, household.members, people, myUserId, lang]);
  const cooks = useMemo(() => map ?? {}, [map]);

  const cookOf = useCallback(
    (date: string, meal?: DayMeal) => {
      const a = cooks[slotKey(date, meal)];
      return a?.cook ? optionFor(a.cook, options, myUserId, a.cookName) : null;
    },
    [cooks, options, myUserId],
  );

  const setCook = useCallback(
    async (night: PlanNight, cook: CookRef | null) => {
      const picked = cook ? optionFor(cook, options, myUserId) : null;
      const name = picked?.key === 'me' ? undefined : picked?.name;
      await updateCooks(db, (m) =>
        setCookIn(m, { date: night.date, meal: night.meal }, cook, { cookName: name, recipeId: night.recipeId, recipeTitle: night.title }),
      );
    },
    [db, options, myUserId],
  );

  const clearCooks = useCallback(
    async (slots: { date: string; meal?: DayMeal }[]) => {
      if (!slots.some((s) => cooks[slotKey(s.date, s.meal)]?.cook)) return;
      await updateCooks(db, (m) => slots.reduce((acc, s) => setCookIn(acc, s, null), m));
    },
    [db, cooks],
  );

  const takesTurns = useCallback((o: CookOption) => inRotation(o, picks), [picks]);

  const setTakesTurns = useCallback(
    async (o: CookOption, on: boolean) => {
      const current = await getProfile(db);
      await saveProfile(db, { ...current, cookRotation: pickForRotation(current.cookRotation, o, on) });
      await refresh();
    },
    [db, refresh],
  );

  const rotate = useCallback(
    async (nights: PlanNight[]) => {
      let before = 0;
      let after = 0;
      await updateCooks(db, (m) => {
        before = Object.values(m).filter((a) => a.cook).length;
        const next = rotateCooks(nights, m, rotationCandidates(options, picks), myUserId);
        after = Object.values(next).filter((a) => a.cook).length;
        return next;
      });
      return after - before;
    },
    [db, options, picks, myUserId],
  );

  return { cooks, ready: map !== undefined, options, myUserId, cookOf, setCook, clearCooks, takesTurns, setTakesTurns, rotate };
}

// ---------- Background: household sync + reminders ----------

/**
 * One per table and app session: once a table is found missing, its sync stays off until
 * the app restarts (web: until the tab closes). Dinners and breakfasts/lunches are apart,
 * so a household that ran 0011 but not 0015 still shares its dinner cooks.
 */
const runners: Record<CookLane, ReturnType<typeof cookSyncRunner>> = {
  dinner: cookSyncRunner(undefined, sessionMemo()),
  daytime: cookSyncRunner(undefined, sessionMemo('daytime'), 'daytime'),
};
const LANES: CookLane[] = ['dinner', 'daytime'];
const allOff = () => LANES.every((l) => runners[l].disabled);

/** Live updates from other members for one table, only once it's known to exist. */
function useLiveCooks(lane: CookLane, on: boolean, hid: string | undefined, schedule: () => void): void {
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !hid || !on) return;
    const table = cookTable(lane);
    const channel = sb
      .channel(`${table.replace(/_/g, '-')}-${hid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table, filter: `household_id=eq.${hid}` }, () => schedule())
      .subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  }, [lane, on, hid, schedule]);
}

function useCookHouseholdSync(): void {
  const db = useSQLiteContext();
  const { household } = useAppData();
  const hid = household.household?.id;
  const myUserId = household.myUserId;
  const [liveDinner, setLiveDinner] = useState(false);
  const [liveDaytime, setLiveDaytime] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  const store = useMemo<CookStore>(() => ({ load: () => loadCooks(db), save: (s) => saveCooks(db, s) }), [db]);

  const syncNow = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !hid || allOff()) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        // One table after the other: both read and write the same assignments on this device.
        for (const lane of LANES) {
          const r = await runners[lane].run(store, supabaseCookRemote(sb, lane), hid, myUserId);
          if (r && !r.missing) (lane === 'dinner' ? setLiveDinner : setLiveDaytime)(true);
        }
      } while (again.current && !allOff());
    } finally {
      running.current = false;
    }
  }, [store, hid, myUserId]);

  const schedule = useCallback(() => {
    if (!hid || allOff()) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      syncNow();
    }, 800);
  }, [hid, syncNow]);

  // Start, on local changes, and when the app comes back.
  useEffect(() => {
    if (!hid) return;
    syncNow();
    cookListeners.add(schedule);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') syncNow();
    });
    return () => {
      cookListeners.delete(schedule);
      sub.remove();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [hid, syncNow, schedule]);

  useLiveCooks('dinner', liveDinner, hid, schedule);
  useLiveCooks('daytime', liveDaytime, hid, schedule);
}

/** Phones: keep the "you're cooking tomorrow" reminders in step with the plan, the cooks and the settings. */
function useCookReminders(): void {
  const { ready, items, profile, planningProfile, tasteRatings, allRecipes, bankVersions, household, people } = useAppData();
  const saved = useSavedPlan();
  const map = useCookMap();
  const myUserId = household.myUserId;
  const members = household.household ? household.members : undefined;
  const { on, hour, minute, people: forPeople } = cookReminderOf(profile);
  const [wake, setWake] = useState(0);
  // Reminder text is in the app language: reschedule when it changes.
  const { lang } = useT();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setWake((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || !ready || saved === undefined || map === undefined) return;
    const t = setTimeout(() => {
      const now = new Date();
      const today = toISODate(now);
      const settings = { on, hour, minute, people: forPeople };
      const due = Object.values(map).some((a) => a.date > today && remindsHere(a.cook, myUserId, settings));
      // Only plan the week (for "ingredients missing") when a reminder is due.
      const plan =
        due && saved
          ? planWeek(allRecipes, items, planningProfile, tasteRatings, { ...saved, versions: bankVersions }, new Date(`${saved.start}T12:00:00`))
          : undefined;
      const nights: ReminderNight[] = [];
      if (plan && saved) {
        if (planMeals(saved).includes('dinner')) {
          for (const d of plan.days) nights.push({ date: d.date, title: d.title, missing: d.missing.length, off: saved.skip.includes(d.date) });
        }
        // Breakfasts and lunches, when the plan has them. A leftovers lunch has nothing to cook.
        for (const [meal, list] of [['breakfast', plan.breakfasts], ['lunch', plan.lunches]] as const) {
          const skip = slotsOf(saved, meal).skip;
          for (const d of list ?? []) nights.push({ date: d.date, meal, title: d.title, missing: d.missing.length, off: skip.includes(d.date) || !!d.leftoversOf });
        }
      }
      // Meals to remind about that aren't in this device's plan (another member planned them).
      for (const a of Object.values(map)) {
        const meal = a.meal ?? 'dinner';
        if (a.date > today && !nights.some((n) => n.date === a.date && (n.meal ?? 'dinner') === meal)) {
          nights.push({ date: a.date, meal: a.meal, title: a.recipeTitle, off: false });
        }
      }
      // Names for "Mia is cooking … tomorrow".
      const options = cookOptions(members ?? [], people, myUserId);
      rescheduleCookReminders(desiredCookReminders({ nights, map, myUserId, settings, now, options })).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [ready, saved, map, myUserId, members, people, on, hour, minute, forPeople, allRecipes, items, planningProfile, tasteRatings, bankVersions, wake, lang]);
}

/** Mounted once inside the app's data provider (src/app/_layout.tsx). */
export function CookSync(): null {
  useCookHouseholdSync();
  useCookReminders();
  return null;
}
