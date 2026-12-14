// App-wide data: loads from SQLite once, exposes a refresh() after writes,
// keeps the nightly nudges in sync with the inventory, and (when signed in to a
// household) syncs shared food, list, and recipes with the other members.
// Also keeps the phone's copy of the shared recipe bank up to date.
//
// Speed: nearly every screen reads this, and the busy ones work out suggestions from
// it, so each value keeps its identity until its data really changes. After a bookmark,
// refresh() re-reads the bookmarks but hands screens the same food, recipes and profile,
// so nothing is worked out again. The recipe bank (thousands of recipes, megabytes) is
// read at start and again only after a download brings new recipes.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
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
import { planTable, type Member, type Person } from './domain/household';
import { listPeople } from './db/people';
import { bankCheckDue, combineRecipes, listBankRecipes, pullBank, supabaseBankRemote, type BankRecipes } from './sync/bank';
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
import { keepUnchanged } from './lib/keepUnchanged';
import { resolveLanguage, setLanguage } from './i18n';
import { useT } from './i18n/LanguageProvider';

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

/** What's read from the database, apart from the recipe bank. */
interface Loaded {
  items: InventoryItem[];
  profile: Profile;
  ratings: Rating[];
  marks: RecipeMark[];
  savedRecipes: Recipe[];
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
  const [items, profile, ratings, marks, savedRecipes, recentCooks, stats, shopping, usedCounts, today, appSettings, people] = await Promise.all([
    repo.listItems(db),
    repo.getProfile(db),
    repo.listRatings(db),
    repo.listMarks(db),
    repo.listSavedRecipes(db),
    repo.recentCooks(db),
    repo.wasteStats(db),
    repo.listShopping(db),
    repo.usedCounts(db),
    repo.todayTotals(db),
    loadAppSettings(db),
    listPeople(db),
  ]);
  return { items, profile, ratings, marks, savedRecipes, recentCooks, stats, shopping, usedCounts, today, appSettings, people };
}

const NOTHING_LOADED: Loaded = {
  items: [],
  profile: repo.DEFAULT_PROFILE,
  ratings: [],
  marks: [],
  savedRecipes: [],
  appSettings: DEFAULT_APP_SETTINGS,
  recentCooks: [],
  stats: { used: 0, tossed: 0 },
  shopping: [],
  usedCounts: new Map<string, number>(),
  today: { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 },
  people: [],
};
const NO_BANK: BankRecipes = { recipes: [], variants: new Map<string, Recipe>() };
const NO_MEMBERS: Member[] = [];

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [bank, setBank] = useState<BankRecipes | null>(null);
  // Reads can finish out of order; show only the newest of each kind.
  const reads = useRef({ started: 0, shown: 0, bankStarted: 0, bankShown: 0 });

  // Re-read everything but the bank: local changes never touch it.
  const reload = useCallback(async () => {
    const n = ++reads.current.started;
    const d = await loadAll(db);
    if (n < reads.current.shown) return;
    reads.current.shown = n;
    setLoaded((prev) => keepUnchanged(prev, d));
    rescheduleNudges(d.items, d.profile).catch(() => {});
  }, [db]);

  const reloadBank = useCallback(async () => {
    const n = ++reads.current.bankStarted;
    const b = await listBankRecipes(db);
    if (n < reads.current.bankShown) return;
    reads.current.bankShown = n;
    setBank(b);
  }, [db]);

  const household = useHouseholdSync(db, loaded?.profile ?? null, reload);
  const { scheduleSync } = household;
  // After any local change: re-read, then upload to the household shortly after.
  const refresh = useCallback(async () => {
    await reload();
    scheduleSync();
  }, [reload, scheduleSync]);

  useEffect(() => {
    reload();
    reloadBank();
  }, [reload, reloadBank]);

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
        // App settings first: tiny, and checked more often than the bank.
        const settingsChanged = (await appSettingsCheckDue(db)) && (await pullAppSettings(db, supabaseSettingsRemote(sb)));
        const bankChanged = (await bankCheckDue(db)) && (await pullBank(db, supabaseBankRemote(sb))) > 0;
        if (bankChanged) await reloadBank();
        if (settingsChanged) await reload();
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
  }, [db, reload, reloadBank]);

  // Each value below is worked out again only when what it's made from changes.
  const d = loaded ?? NOTHING_LOADED;
  const b = bank ?? NO_BANK;
  const { profile, people, ratings, marks, savedRecipes } = d;

  // The app language: your setting, else the device's (from the LanguageProvider above).
  // Some values below hold text (a household member without a name is "Someone"), so
  // they're built in this language and built again when it changes. ProfileLanguage
  // (app/_layout.tsx) sets the same language for the screens, but renders after this.
  const { deviceLang } = useT();
  const lang = resolveLanguage(profile.language, [deviceLang]);
  setLanguage(lang);

  // Store meals from the stores you shop at; other profile changes keep the same list.
  const storesKey = JSON.stringify(profile.myStores);
  const storeMeals = useMemo(() => storeMealsFor(JSON.parse(storesKey)), [storesKey]);
  const allRecipes = useMemo(
    () => combineRecipes(savedRecipes, b.recipes, BUILTIN_RECIPES, storeMeals),
    [savedRecipes, b.recipes, storeMeals],
  );
  const bankVersions = useMemo(() => versionsByMain(b.variants.values()), [b.variants]);

  // Who you're cooking for: household members (if in one) and people without an account.
  // Their allergies are absolute; their dislikes and spice preference only rank recipes lower.
  const members = household.household ? household.members : NO_MEMBERS;
  const { myUserId } = household;
  const planningProfile = useMemo<Profile>(() => {
    const table = planTable(profile, members, people, profile.cookingFor, myUserId);
    return { ...profile, allergies: table.allergies, cookingForPrefs: table.prefs, cookingForServings: table.servings };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lang: the names of people without one are text
  }, [profile, members, people, myUserId, lang]);

  const tasteRatings = useMemo(() => withLikes(ratings, marks), [ratings, marks]);
  const markOf = useMemo(() => {
    const marksById = new Map(marks.map((m) => [m.recipeId, m]));
    return (id: string) => marksById.get(id);
  }, [marks]);

  const allergies = planningProfile.allergies;
  const dislikes = planningProfile.dislikes;
  const findRecipe = useMemo(() => {
    const byId = new Map(allRecipes.map((r) => [r.id, r]));
    // Store meals open from the Store meals page even for stores you haven't picked.
    const lookup = (id: string) => byId.get(id) ?? b.variants.get(id) ?? pending.get(id) ?? STORE_MEALS.find((r) => r.id === id);
    return (id: string): Recipe | undefined => {
      const direct = lookup(id);
      if (direct) return direct;
      const { baseId, style } = parseVariantId(id);
      const base = lookup(baseId);
      return base ? makeVariant(base, style, allergies, undefined, dislikes).recipe : undefined;
    };
  }, [allRecipes, b.variants, allergies, dislikes]);

  const ready = loaded !== null && bank !== null;
  const value = useMemo<AppData>(
    () => ({
      ...d,
      tasteRatings,
      markOf,
      planningProfile,
      household,
      ready,
      allRecipes,
      bankVersions,
      refresh,
      findRecipe,
    }),
    [d, tasteRatings, markOf, planningProfile, household, ready, allRecipes, bankVersions, refresh, findRecipe],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppData must be used inside AppDataProvider');
  return v;
}

