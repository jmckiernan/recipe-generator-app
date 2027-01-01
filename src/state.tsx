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
//
// Drinks are kept apart from food (domain/drinks): allRecipes, savedRecipes and
// findRecipe never hold one. `drinks` has the ones the Drinks setting shows.
//
// On the web, Already Dinner can be open in several tabs on one database (db/tabs.ts): when
// another tab changes something, this tab reads it again, so food added in one shows
// in the other.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useOtherTabChanges, useSQLiteContext } from './db/context';
import type { DrinksSetting, InventoryItem, Profile, Rating, Recipe, RecipeMark, ShoppingItem } from './domain/types';
import * as repo from './db/repo';
import { BUILTIN_RECIPES } from './data/recipes';
import { BUILTIN_DRINKS } from './data/drinks';
// cocktails.web.ts on the web; cocktails.ts (none, and no alcohol) on iOS and Android.
import { ALCOHOL_ALLOWED, COCKTAILS } from './data/cocktails';
import { drinkVisible, effectiveDrinks, isDrink, splitDrinks } from './domain/drinks';
import { STORE_MEALS, storeMealsFor } from './data/storeMeals';
import { rescheduleNudges } from './notifications';
import { makeVariant, parseVariantId } from './domain/variants';
import { versionsByMain, type BankVersions } from './domain/bankVersions';
import type { Macros } from './domain/nutrition';
import { useHouseholdSync, type HouseholdSync } from './sync/useHouseholdSync';
import { planTable, type Member, type Person } from './domain/household';
import { listPeople } from './db/people';
import { listPurchases } from './db/prices';
import { listMealsOut } from './db/mealsOut';
import type { MealOut } from './domain/mealsOut';
import type { PhotoUndo } from './domain/photoStock';
import type { Purchase } from './domain/prices';
import { setPriceBook } from './domain/cost';
import { loadSavedMembers, type SavedMembers } from './db/householdMembers';
import { listUserCollections } from './db/userCollections';
import type { UserCollection } from './domain/userCollections';
import { listMealPrepChoices } from './db/mealPrepCollection';
import type { MealPrepChoice } from './domain/mealPrepCollection';
import { bankCheckDue, combineRecipes, listBankRecipes, pullBank, supabaseBankRemote, type BankRecipes } from './sync/bank';
import {
  appSettingsCheckDue,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  pullAppSettings,
  supabaseSettingsRemote,
  type AppSettings,
} from './sync/appSettings';
import { watchAppSettings } from './sync/appSettingsLive';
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
  /** Collections you made yourself (domain/userCollections), oldest first. */
  userCollections: UserCollection[];
  /** Your changes to the Meal prep collection (domain/mealPrepCollection), newest first. */
  mealPrepChoices: MealPrepChoice[];
  /**
   * Ratings plus likes. Use this for anything that learns your taste (suggestions,
   * plans, shopping ideas); use `ratings` where stars themselves are shown.
   */
  tasteRatings: Rating[];
  markOf: (recipeId: string) => RecipeMark | undefined;
  /** Your saved and imported recipes. Food only: saved drinks are in `drinks`. */
  savedRecipes: Recipe[];
  /** Saved + recipe bank + built-in recipes (main recipes only, no bank versions),
   *  plus store meals from the stores you shop at. Food only, never a drink. */
  allRecipes: Recipe[];
  /**
   * The drinks the Drinks setting shows, yours first: none when it's off; zero-proof
   * drinks; and with "All drinks" (the web only) cocktails too.
   */
  drinks: Recipe[];
  /** The Drinks setting in effect on this device. "all" only where this build may show alcohol. */
  drinksSetting: DrinksSetting;
  /** This build may show drinks with alcohol: the web app. The phone app shows zero-proof drinks only. */
  alcoholAllowed: boolean;
  /** A drink the Drinks setting shows, by id. */
  findDrink: (id: string) => Recipe | undefined;
  /** Why a drink isn't shown: Drinks are off, or it has alcohol. Undefined if there's no such drink. */
  hiddenDrink: (id: string) => 'off' | 'alcohol' | undefined;
  /** Ready-made 20-minute and high-protein versions of bank dishes, by dish id. */
  bankVersions: Map<string, BankVersions>;
  /** App-wide settings an admin can change (Taste → Admin). */
  appSettings: AppSettings;
  recentCooks: string[];
  stats: { used: number; tossed: number };
  shopping: ShoppingItem[];
  usedCounts: Map<string, number>;
  today: Macros & { meals: number };
  /** Prices you (or the household) paid, newest first (domain/prices). Every cost estimate uses them. */
  purchases: Purchase[];
  /** Meals out you (or the household) saved, newest first (domain/mealsOut). Never in a cost estimate. */
  mealsOut: MealOut[];
  /** The last food photo saved, while it can be undone (repo.undoPhotoFood). */
  photoUndo: PhotoUndo | null;
  refresh: () => Promise<void>;
  /** A food recipe by id (or a version of one). Never a drink: see findDrink. */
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
  userCollections: UserCollection[];
  mealPrepChoices: MealPrepChoice[];
  savedRecipes: Recipe[];
  recentCooks: string[];
  stats: { used: number; tossed: number };
  shopping: ShoppingItem[];
  usedCounts: Map<string, number>;
  today: Macros & { meals: number };
  /** App-wide settings an admin can change (src/sync/appSettings.ts). */
  appSettings: AppSettings;
  people: Person[];
  /** The household's members as last seen (db/householdMembers): their allergies before the list arrives. */
  savedMembers: SavedMembers | null;
  purchases: Purchase[];
  mealsOut: MealOut[];
  photoUndo: PhotoUndo | null;
}

/**
 * The app's own recipes and drinks. A saved copy never stands in for one: nothing in
 * the app saves one under its id, so such a copy came from somewhere else.
 */
const APP_RECIPE_IDS = new Set([...BUILTIN_RECIPES, ...BUILTIN_DRINKS, ...COCKTAILS, ...STORE_MEALS].map((r) => r.id));

async function loadAll(db: SQLiteDatabase): Promise<Loaded> {
  const [items, profile, ratings, marks, userCollections, mealPrepChoices, savedRecipes, recentCooks, stats, shopping, usedCounts, today, appSettings, people, savedMembers, purchases, mealsOut, photoUndo] = await Promise.all([
    repo.listItems(db),
    repo.getProfile(db),
    repo.listRatings(db),
    repo.listMarks(db),
    listUserCollections(db),
    listMealPrepChoices(db),
    repo.listSavedRecipes(db).then((saved) => saved.filter((r) => !APP_RECIPE_IDS.has(r.id))),
    repo.recentCooks(db),
    repo.wasteStats(db),
    repo.listShopping(db),
    repo.usedCounts(db),
    repo.todayTotals(db),
    loadAppSettings(db),
    listPeople(db),
    loadSavedMembers(db),
    listPurchases(db),
    listMealsOut(db),
    repo.getPhotoUndo(db),
  ]);
  return { items, profile, ratings, marks, userCollections, mealPrepChoices, savedRecipes, recentCooks, stats, shopping, usedCounts, today, appSettings, people, savedMembers, purchases, mealsOut, photoUndo };
}

const NOTHING_LOADED: Loaded = {
  items: [],
  profile: repo.DEFAULT_PROFILE,
  ratings: [],
  marks: [],
  userCollections: [],
  mealPrepChoices: [],
  savedRecipes: [],
  appSettings: DEFAULT_APP_SETTINGS,
  recentCooks: [],
  stats: { used: 0, tossed: 0 },
  shopping: [],
  usedCounts: new Map<string, number>(),
  today: { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 },
  people: [],
  savedMembers: null,
  purchases: [],
  mealsOut: [],
  photoUndo: null,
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
    // Every cost estimate reads your prices; set them before anything shows the new data.
    setPriceBook(d.purchases);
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

  // Another tab changed something: read it again (the bank only when it changed: it's big).
  const otherTabChanged = useCallback(
    (tables: string[]) => {
      // A failed read (that tab closing mid-way) is retried by the next change.
      if (tables.some((t) => t === '*' || t === 'bank_recipes')) reloadBank().catch(() => {});
      if (tables.some((t) => t !== 'bank_recipes')) reload().catch(() => {});
    },
    [reload, reloadBank],
  );
  useOtherTabChanges(otherTabChanged);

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

  // App settings (what the admin changes) and the recipe bank: downloaded at start and
  // when the app comes back to the front. Settings are tiny, so they're also checked
  // while the app is open (at most every 5 minutes), and at once when Supabase Realtime
  // says one changed. The bank, at most every few hours. Offline or not set up: try next time.
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    const remote = supabaseSettingsRemote(sb);
    let settingsBusy = false;
    let settingsAgain = false;
    const checkSettings = async (now: boolean) => {
      if (settingsBusy) {
        settingsAgain ||= now;
        return;
      }
      settingsBusy = true;
      try {
        let force = now;
        do {
          settingsAgain = false;
          if ((force || (await appSettingsCheckDue(db))) && (await pullAppSettings(db, remote))) await reload();
          force = true;
        } while (settingsAgain);
      } catch {
        // Network trouble; the next check retries.
      } finally {
        settingsBusy = false;
      }
    };
    let bankBusy = false;
    const checkBank = async () => {
      if (bankBusy) return;
      bankBusy = true;
      try {
        if ((await bankCheckDue(db)) && (await pullBank(db, supabaseBankRemote(sb))) > 0) await reloadBank();
      } catch {
        // Network trouble; the next check retries.
      } finally {
        bankBusy = false;
      }
    };
    // Settings first: tiny, and they can change what the bank screens show.
    const check = () => checkSettings(false).then(checkBank);
    check();
    const live = watchAppSettings(sb, () => void checkSettings(true));
    if (AppState.currentState !== 'background') live.start();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        live.start();
        check();
      } else if (s === 'background') {
        live.stop();
      }
    });
    // The 5-minute check while open (each tick only reads when one is due).
    const tick = setInterval(() => {
      if (AppState.currentState === 'active') void checkSettings(false);
    }, 60_000);
    return () => {
      sub.remove();
      live.stop();
      clearInterval(tick);
    };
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
  // Food and drinks apart: no drink reaches Tonight, the week plan, search or any other food feature.
  const split = useMemo(
    () => splitDrinks(combineRecipes(savedRecipes, b.recipes, BUILTIN_RECIPES, storeMeals)),
    [savedRecipes, b.recipes, storeMeals],
  );
  const allRecipes = split.food;
  const bankVersions = useMemo(() => versionsByMain(b.variants.values()), [b.variants]);

  // Who you're cooking for: household members (if in one) and people without an account.
  // Their allergies are absolute; their dislikes and spice preference only rank recipes lower.
  // Until the household's list is read (at start, or with no connection) the members last
  // seen stand in, so their allergies count from the first screen.
  const members = household.membersReady
    ? household.members
    : household.householdKnown && !household.household
      ? NO_MEMBERS
      : (d.savedMembers?.members ?? NO_MEMBERS);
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
    // An AI result waiting to be saved can be a drink: that's findDrink's.
    const food = (r: Recipe | undefined) => (r && !isDrink(r) ? r : undefined);
    const lookup = (id: string) => byId.get(id) ?? b.variants.get(id) ?? food(pending.get(id)) ?? STORE_MEALS.find((r) => r.id === id);
    return (id: string): Recipe | undefined => {
      const direct = lookup(id);
      if (direct) return direct;
      const { baseId, style } = parseVariantId(id);
      const base = lookup(baseId);
      return base ? makeVariant(base, style, allergies, undefined, dislikes).recipe : undefined;
    };
  }, [allRecipes, b.variants, allergies, dislikes]);

  // Drinks: the ones the Drinks setting shows, and lookups by id for a drink's page.
  const drinksSetting = effectiveDrinks(profile.drinks, ALCOHOL_ALLOWED);
  const drinkPool = useMemo(() => combineRecipes(split.drinks, BUILTIN_DRINKS, COCKTAILS), [split.drinks]);
  const drinks = useMemo(() => drinkPool.filter((r) => drinkVisible(r, drinksSetting)), [drinkPool, drinksSetting]);
  const { findDrink, hiddenDrink } = useMemo(() => {
    const byId = new Map(drinkPool.map((r) => [r.id, r]));
    // An AI result waiting to be saved can be a drink.
    const anyDrink = (id: string) => {
      const r = byId.get(id) ?? pending.get(id);
      return r && isDrink(r) ? r : undefined;
    };
    return {
      findDrink: (id: string) => {
        const r = anyDrink(id);
        return r && drinkVisible(r, drinksSetting) ? r : undefined;
      },
      hiddenDrink: (id: string): 'off' | 'alcohol' | undefined => {
        const r = anyDrink(id);
        if (!r || drinkVisible(r, drinksSetting)) return undefined;
        return drinksSetting === 'off' ? 'off' : 'alcohol';
      },
    };
  }, [drinkPool, drinksSetting]);
  const savedFood = useMemo(() => savedRecipes.filter((r) => !isDrink(r)), [savedRecipes]);

  const ready = loaded !== null && bank !== null;
  const value = useMemo<AppData>(
    () => ({
      ...d,
      savedRecipes: savedFood,
      drinks,
      drinksSetting,
      alcoholAllowed: ALCOHOL_ALLOWED,
      findDrink,
      hiddenDrink,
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
    [d, savedFood, drinks, drinksSetting, findDrink, hiddenDrink, tasteRatings, markOf, planningProfile, household, ready, allRecipes, bankVersions, refresh, findRecipe],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppData must be used inside AppDataProvider');
  return v;
}

