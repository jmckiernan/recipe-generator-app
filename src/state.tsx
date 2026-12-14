// App-wide data: loads from SQLite once, exposes a refresh() after writes,
// keeps the nightly nudges in sync with the inventory, and (when signed in to a
// household) syncs shared food, list, and recipes with the other members.
// Also keeps the phone's copy of the shared recipe bank up to date.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import type { InventoryItem, Profile, Rating, Recipe, RecipeMark, ShoppingItem } from './domain/types';
import * as repo from './db/repo';
import { BUILTIN_RECIPES } from './data/recipes';
import { STORE_MEALS, storeMealsFor } from './data/storeMeals';
import { rescheduleNudges } from './notifications';
import { makeVariant, parseVariantId } from './domain/variants';
import { versionsByMain, type BankVersions } from './domain/bankVersions';
import type { Macros } from './domain/nutrition';
import { useHouseholdSync, type HouseholdSync } from './sync/useHouseholdSync';
import { planTable, type Person } from './domain/household';
import { listPeople } from './db/people';
import { bankCheckDue, combineRecipes, listBankRecipes, pullBank, supabaseBankRemote } from './sync/bank';
import {
  appSettingsCheckDue,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  pullAppSettings,
  supabaseSettingsRemote,
  type AppSettings,
} from './sync/appSettings';
import { getSupabase } from './sync/supabase';
import { withLikes } from './domain/taste';

interface AppData {
  ready: boolean;
  items: InventoryItem[];
  profile: Profile;
  /**
   * Your profile with the allergies of whoever you're cooking for added.
   * Use this for anything that suggests food; use `profile` for editing settings.
   */
  planningProfile: Profile;
  household: HouseholdSync;
  /** People without an account (kids) you cook for. They count in "Cooking for" with members. */
  people: Person[];
  ratings: Rating[];
  /** Bookmarks ("want to cook") and likes. */
  marks: RecipeMark[];
  /**
   * Ratings plus likes. Use this for anything that learns your taste (suggestions,
   * plans, shopping ideas); use `ratings` where stars themselves are shown.
   */
  tasteRatings: Rating[];
  markOf: (recipeId: string) => RecipeMark | undefined;
  savedRecipes: Recipe[];
  /** Saved + recipe bank + built-in recipes (main recipes only, no bank versions),
   *  plus store meals from the stores you shop at. */
  allRecipes: Recipe[];
  /** Ready-made 20-minute and high-protein versions of bank dishes, by dish id. */
  bankVersions: Map<string, BankVersions>;
  /** App-wide settings an admin can change (Taste → Admin). */
  appSettings: AppSettings;
  recentCooks: string[];
  stats: { used: number; tossed: number };
  shopping: ShoppingItem[];
  usedCounts: Map<string, number>;
  today: Macros & { meals: number };
  refresh: () => Promise<void>;
  findRecipe: (id: string) => Recipe | undefined;
}

const Ctx = createContext<AppData | null>(null);

/** Temporary home for AI results that haven't been saved yet. */
const pending = new Map<string, Recipe>();
export const pendingRecipes = {
  put: (r: Recipe) => pending.set(r.id, r),
  get: (id: string) => pending.get(id),
};

interface Loaded {
  items: InventoryItem[];
  profile: Profile;
  ratings: Rating[];
  marks: RecipeMark[];
  savedRecipes: Recipe[];
  bankRecipes: Recipe[];
  /** Ready-made quick / high-protein versions of bank recipes, by id. */
  bankVariants: Map<string, Recipe>;
  recentCooks: string[];
  stats: { used: number; tossed: number };
  shopping: ShoppingItem[];
  usedCounts: Map<string, number>;
  today: Macros & { meals: number };
  /** App-wide settings an admin can change (src/sync/appSettings.ts). */
  appSettings: AppSettings;
  people: Person[];
}

async function loadAll(db: SQLiteDatabase): Promise<Loaded> {
  const [items, profile, ratings, marks, savedRecipes, bank, recentCooks, stats, shopping, usedCounts, today, appSettings, people] = await Promise.all([
    repo.listItems(db),
    repo.getProfile(db),
    repo.listRatings(db),
    repo.listMarks(db),
    repo.listSavedRecipes(db),
    listBankRecipes(db),
    repo.recentCooks(db),
    repo.wasteStats(db),
    repo.listShopping(db),
    repo.usedCounts(db),
    repo.todayTotals(db),
    loadAppSettings(db),
    listPeople(db),
  ]);
  return {
    items,
    profile,
    ratings,
    marks,
    savedRecipes,
    bankRecipes: bank.recipes,
    bankVariants: bank.variants,
    recentCooks,
    stats,
    shopping,
    usedCounts,
    today,
    appSettings,
    people,
  };
}

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  const apply = useCallback((d: Loaded) => {
    setLoaded(d);
    rescheduleNudges(d.items, d.profile).catch(() => {});
  }, []);

  const reload = useCallback(async () => apply(await loadAll(db)), [db, apply]);
  const household = useHouseholdSync(db, loaded?.profile ?? null, reload);
  const { scheduleSync } = household;
  // After any local change: re-read, then upload to the household shortly after.
  const refresh = useCallback(async () => {
    await reload();
    scheduleSync();
  }, [reload, scheduleSync]);

  useEffect(() => {
    let cancelled = false;
    loadAll(db).then((d) => {
      if (!cancelled) apply(d);
    });
    return () => {
      cancelled = true;
    };
  }, [db, apply]);

  // Recipe bank: download new and changed recipes at start and when the app comes
  // back to the front, at most every few hours. Offline or not set up: try next time.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    let running = false;
    const check = async () => {
      if (running) return;
      running = true;
      try {
        let changed = false;
        // App settings first: tiny, and checked more often than the bank.
        if (await appSettingsCheckDue(db)) changed = (await pullAppSettings(db, supabaseSettingsRemote(sb))) || changed;
        if (await bankCheckDue(db)) changed = (await pullBank(db, supabaseBankRemote(sb))) > 0 || changed;
        if (changed) await reload();
      } catch {
        // Network trouble; the next check retries.
      } finally {
        running = false;
      }
    };
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
  }, [db, reload]);

  const value = useMemo<AppData>(() => {
    const d = loaded ?? {
      items: [],
      profile: repo.DEFAULT_PROFILE,
      ratings: [],
      marks: [],
      savedRecipes: [],
      bankRecipes: [],
      bankVariants: new Map<string, Recipe>(),
      appSettings: DEFAULT_APP_SETTINGS,
      recentCooks: [],
      stats: { used: 0, tossed: 0 },
      shopping: [],
      usedCounts: new Map<string, number>(),
      today: { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 },
      people: [],
    };
    const allRecipes = combineRecipes(d.savedRecipes, d.bankRecipes, BUILTIN_RECIPES, storeMealsFor(d.profile.myStores));
    const bankVersions = versionsByMain(d.bankVariants.values());
    // Who you're cooking for: household members (if in one) and people without an account.
    // Their allergies are absolute; their dislikes and spice preference only rank recipes lower.
    const members = household.household ? household.members : [];
    const table = planTable(d.profile, members, d.people, d.profile.cookingFor, household.myUserId);
    const planningProfile: Profile = {
      ...d.profile,
      allergies: table.allergies,
      cookingForPrefs: table.prefs,
      cookingForServings: table.servings,
    };
    const marksById = new Map(d.marks.map((m) => [m.recipeId, m]));
    return {
      ...d,
      tasteRatings: withLikes(d.ratings, d.marks),
      markOf: (id) => marksById.get(id),
      planningProfile,
      household,
      ready: loaded !== null,
      allRecipes,
      bankVersions,
      refresh,
      findRecipe: (id) => {
        // Store meals open from the Store meals page even for stores you haven't picked.
        const direct =
          allRecipes.find((r) => r.id === id) ?? d.bankVariants.get(id) ?? pending.get(id) ?? STORE_MEALS.find((r) => r.id === id);
        if (direct) return direct;
        const { baseId, style } = parseVariantId(id);
        const base =
          allRecipes.find((r) => r.id === baseId) ??
          d.bankVariants.get(baseId) ??
          pending.get(baseId) ??
          STORE_MEALS.find((r) => r.id === baseId);
        return base ? makeVariant(base, style, planningProfile.allergies, undefined, planningProfile.dislikes).recipe : undefined;
      },
    };
  }, [loaded, refresh, household]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppData must be used inside AppDataProvider');
  return v;
}

