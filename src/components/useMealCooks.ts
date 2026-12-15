// Who's cooking: the assignments on this device, the picker's people, and the
// background work (household sync of meal_plan_cooks, and the day-before
// reminders on phones).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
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
  type CookMap,
  type CookOption,
  type CookRef,
  type PlanNight,
  type ReminderNight,
} from '../domain/mealCooks';
import { planWeek } from '../domain/weekPlan';
import { toISODate } from '../domain/shelfLife';
import { rescheduleCookReminders } from '../notifications';
import { getSupabase } from '../sync/supabase';
import { cookSyncRunner, sessionMemo, supabaseCookRemote, type CookStore } from '../sync/cookSync';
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
  /** The picker option for a night's cook, or null for Anyone. */
  cookOf: (date: string) => CookOption | null;
  setCook: (night: PlanNight, cook: CookRef | null) => Promise<void>;
  /** Does "Rotate cooks" include this person? Your choice on this device, else everyone but young children. */
  takesTurns: (o: CookOption) => boolean;
  /** Put someone in or out of the rotation (saved on this device). */
  setTakesTurns: (o: CookOption, on: boolean) => Promise<void>;
  /** Spread the week's unassigned dinners between those who take turns. Returns how many were assigned. */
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
    (date: string) => {
      const a = cooks[date];
      return a?.cook ? optionFor(a.cook, options, myUserId, a.cookName) : null;
    },
    [cooks, options, myUserId],
  );

  const setCook = useCallback(
    async (night: PlanNight, cook: CookRef | null) => {
      const picked = cook ? optionFor(cook, options, myUserId) : null;
      const name = picked?.key === 'me' ? undefined : picked?.name;
      await updateCooks(db, (m) => setCookIn(m, night.date, cook, { cookName: name, recipeId: night.recipeId, recipeTitle: night.title }));
    },
    [db, options, myUserId],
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

  return { cooks, ready: map !== undefined, options, myUserId, cookOf, setCook, takesTurns, setTakesTurns, rotate };
}

// ---------- Background: household sync + reminders ----------

/** One per app session: once the table is found missing, sync stays off until the app restarts (web: until the tab closes). */
const runner = cookSyncRunner(undefined, sessionMemo());

function useCookHouseholdSync(): void {
  const db = useSQLiteContext();
  const { household } = useAppData();
  const hid = household.household?.id;
  const myUserId = household.myUserId;
  const [live, setLive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const again = useRef(false);

  const store = useMemo<CookStore>(() => ({ load: () => loadCooks(db), save: (s) => saveCooks(db, s) }), [db]);

  const syncNow = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !hid || runner.disabled) return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        const r = await runner.run(store, supabaseCookRemote(sb), hid, myUserId);
        if (r && !r.missing) setLive(true);
      } while (again.current && !runner.disabled);
    } finally {
      running.current = false;
    }
  }, [store, hid, myUserId]);

  const schedule = useCallback(() => {
    if (!hid || runner.disabled) return;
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

  // Live updates from other members, only once the table is known to exist.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !hid || !live) return;
    const channel = sb
      .channel(`meal-plan-cooks-${hid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meal_plan_cooks', filter: `household_id=eq.${hid}` }, () => schedule())
      .subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  }, [hid, live, schedule]);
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
      const days =
        due && saved
          ? planWeek(allRecipes, items, planningProfile, tasteRatings, { ...saved, versions: bankVersions }, new Date(`${saved.start}T12:00:00`)).days
          : [];
      const nights: ReminderNight[] = days.map((d) => ({ date: d.date, title: d.title, missing: d.missing.length, off: saved?.skip.includes(d.date) }));
      // Dinners to remind about that aren't in this device's plan (another member planned them).
      for (const a of Object.values(map)) {
        if (a.date > today && !nights.some((n) => n.date === a.date)) nights.push({ date: a.date, title: a.recipeTitle, off: false });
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
