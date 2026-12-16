// App-wide settings an admin changes from the app (src/app/admin/), stored in
// Supabase `app_settings` (supabase/migrations/0005_app_settings.sql). Every
// phone keeps a copy so the app works offline, and refreshes it at start, when it
// comes back to the front and every few minutes while open (at most every 5
// minutes), and at once when Supabase Realtime says a setting changed (migration
// 0019; src/sync/appSettingsLive.ts). Only admins can change them: the database
// enforces that, not the app.

import type { SupabaseClient } from '@supabase/supabase-js';
import { ENOUGH_GOOD_MATCHES } from '../domain/bankFirst';
import {
  DEFAULT_FEATURE_ACCESS,
  DEFAULT_FEATURE_SWITCHES,
  type FeatureAccess,
  type FeatureSwitches,
  parseFeatureAccess,
  parseFeatureSwitches,
} from '../domain/features';
import {
  type Announcement,
  CONTENT_KEYS,
  DEFAULT_ANNOUNCEMENT,
  DEFAULT_SHOP_LINKS,
  DEFAULT_UPGRADE_NOTE,
  parseAnnouncement,
  parseShopLinks,
  parseUpgradeNote,
  type ShopLinks,
  type UpgradeNote,
} from '../domain/content';
import { DEFAULT_SITE_SEARCH_ENGINE, parseSiteSearchEngine, SITE_SEARCH_ENGINE_KEY, type SiteSearchEngine } from '../domain/sites';
import type { Db } from './localStore';
import { getSetting, setSetting } from './bank';

export interface AppSettings {
  /** Tonight offers AI ideas when fewer suggestions than this are good matches. */
  aiOfferMinGoodMatches: number;
  /** Which features need the paid plan (src/domain/features.ts). The server reads the same row. */
  featureAccess: FeatureAccess;
  /** Which features are on, testers only, or off (src/domain/features.ts). The server reads the same row. */
  featureSwitches: FeatureSwitches;
  /** Admin → Content (src/domain/content.ts): the banner, the Upgrade card's note, the shop links. */
  announcement: Announcement;
  upgradeNote: UpgradeNote;
  shopLinks: ShopLinks;
  /** How "Search my sites for me" searches (src/domain/sites.ts). The server reads the same row. */
  siteSearchEngine: SiteSearchEngine;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  aiOfferMinGoodMatches: ENOUGH_GOOD_MATCHES,
  featureAccess: DEFAULT_FEATURE_ACCESS,
  featureSwitches: DEFAULT_FEATURE_SWITCHES,
  announcement: DEFAULT_ANNOUNCEMENT,
  upgradeNote: DEFAULT_UPGRADE_NOTE,
  shopLinks: DEFAULT_SHOP_LINKS,
  siteSearchEngine: DEFAULT_SITE_SEARCH_ENGINE,
};

/**
 * Server key for each setting. The database checks the AI offer's range; the feature
 * list is read defensively instead (unknown or missing features keep their default),
 * here and on the server (server/features.ts, FEATURE_SETTING_KEY).
 */
export const SETTING_KEYS = {
  aiOfferMinGoodMatches: 'ai_offer_min_good_matches',
  featureAccess: 'paid_features',
  featureSwitches: 'feature_switches',
  siteSearchEngine: SITE_SEARCH_ENGINE_KEY,
  ...CONTENT_KEYS,
} as const;
export const AI_OFFER_RANGE = { min: 0, max: 20 };

export interface SettingRow {
  key: string;
  value: unknown;
}

const LOCAL_KEY = 'app_settings';
const CHECKED_KEY = 'app_settings_checked_at';
export const CHECK_EVERY_MS = 5 * 60 * 1000;

const wholeIn = (v: unknown, r: { min: number; max: number }): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= r.min && v <= r.max;

/** Settings from server rows; anything missing or out of range keeps its default. */
export function parseAppSettings(rows: SettingRow[]): AppSettings {
  const out = { ...DEFAULT_APP_SETTINGS };
  const ai = rows.find((r) => r.key === SETTING_KEYS.aiOfferMinGoodMatches)?.value;
  if (wholeIn(ai, AI_OFFER_RANGE)) out.aiOfferMinGoodMatches = ai;
  out.featureAccess = parseFeatureAccess(rows.find((r) => r.key === SETTING_KEYS.featureAccess)?.value);
  out.featureSwitches = parseFeatureSwitches(rows.find((r) => r.key === SETTING_KEYS.featureSwitches)?.value);
  out.announcement = parseAnnouncement(rows.find((r) => r.key === SETTING_KEYS.announcement)?.value);
  out.upgradeNote = parseUpgradeNote(rows.find((r) => r.key === SETTING_KEYS.upgradeNote)?.value);
  out.shopLinks = parseShopLinks(rows.find((r) => r.key === SETTING_KEYS.shopLinks)?.value);
  out.siteSearchEngine = parseSiteSearchEngine(rows.find((r) => r.key === SETTING_KEYS.siteSearchEngine)?.value);
  return out;
}

export async function loadAppSettings(db: Db): Promise<AppSettings> {
  const raw = await getSetting(db, LOCAL_KEY);
  if (!raw) return { ...DEFAULT_APP_SETTINGS };
  try {
    const saved = JSON.parse(raw) as Partial<AppSettings>;
    return parseAppSettings([
      { key: SETTING_KEYS.aiOfferMinGoodMatches, value: saved.aiOfferMinGoodMatches },
      { key: SETTING_KEYS.featureAccess, value: saved.featureAccess },
      { key: SETTING_KEYS.featureSwitches, value: saved.featureSwitches },
      { key: SETTING_KEYS.announcement, value: saved.announcement },
      { key: SETTING_KEYS.upgradeNote, value: saved.upgradeNote },
      { key: SETTING_KEYS.shopLinks, value: saved.shopLinks },
      { key: SETTING_KEYS.siteSearchEngine, value: saved.siteSearchEngine },
    ]);
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export async function saveLocalAppSettings(db: Db, s: AppSettings): Promise<void> {
  await setSetting(db, LOCAL_KEY, JSON.stringify(s));
}

export interface SettingsRemote {
  /** All settings rows; [] when the table isn't set up yet. */
  fetch(): Promise<SettingRow[]>;
  /** Is the signed-in person an admin? */
  isAdmin(): Promise<boolean>;
  /** Change one setting, adding it if it's new (refused by the database unless you're an admin). */
  save(key: string, value: unknown): Promise<void>;
}

export async function appSettingsCheckDue(db: Db, now = new Date()): Promise<boolean> {
  const last = Date.parse((await getSetting(db, CHECKED_KEY)) ?? '');
  return Number.isNaN(last) || now.getTime() - last >= CHECK_EVERY_MS || now.getTime() < last;
}

/**
 * Refresh the local copy. Returns true when something changed. The check is marked done
 * only once the copy is saved: if the app closes or reloads in between, the next start
 * reads again instead of keeping the old switches for 5 minutes.
 */
export async function pullAppSettings(db: Db, remote: SettingsRemote, now = new Date()): Promise<boolean> {
  const before = await loadAppSettings(db);
  const next = parseAppSettings(await remote.fetch());
  const changed = JSON.stringify(before) !== JSON.stringify(next);
  if (changed) await saveLocalAppSettings(db, next);
  await setSetting(db, CHECKED_KEY, now.toISOString());
  return changed;
}

/** Save a new value for everyone, then keep it locally too. */
export async function saveAiOfferMin(db: Db, remote: SettingsRemote, value: number): Promise<void> {
  if (!wholeIn(value, AI_OFFER_RANGE)) throw new Error(`Pick a whole number from ${AI_OFFER_RANGE.min} to ${AI_OFFER_RANGE.max}.`);
  await remote.save(SETTING_KEYS.aiOfferMinGoodMatches, value);
  await saveLocalAppSettings(db, { ...(await loadAppSettings(db)), aiOfferMinGoodMatches: value });
}

/** Save which features need the paid plan, for everyone; then keep it locally too. */
export async function saveFeatureAccess(db: Db, remote: SettingsRemote, access: FeatureAccess): Promise<void> {
  // Only the known features, each 'free' or 'paid' (the same reading the server does).
  const clean = parseFeatureAccess(access);
  await remote.save(SETTING_KEYS.featureAccess, clean);
  await saveLocalAppSettings(db, { ...(await loadAppSettings(db)), featureAccess: clean });
}

/** Save which features are on, testers only or off, for everyone; then keep it locally too. */
export async function saveFeatureSwitches(db: Db, remote: SettingsRemote, switches: FeatureSwitches): Promise<void> {
  const clean = parseFeatureSwitches(switches);
  await remote.save(SETTING_KEYS.featureSwitches, clean);
  await saveLocalAppSettings(db, { ...(await loadAppSettings(db)), featureSwitches: clean });
}

/** Save how "Search my sites for me" searches, for everyone; then keep it locally too. */
export async function saveSiteSearchEngine(db: Db, remote: SettingsRemote, engine: SiteSearchEngine): Promise<void> {
  const clean = parseSiteSearchEngine(engine);
  await remote.save(SETTING_KEYS.siteSearchEngine, clean);
  await saveLocalAppSettings(db, { ...(await loadAppSettings(db)), siteSearchEngine: clean });
}

/**
 * Save one of Admin → Content's settings for everyone, then keep it locally too, read
 * the way phones read it (src/domain/content.ts).
 */
export async function saveContentSetting<K extends 'announcement' | 'upgradeNote' | 'shopLinks'>(
  db: Db,
  remote: SettingsRemote,
  name: K,
  value: AppSettings[K],
): Promise<AppSettings[K]> {
  const clean = parseAppSettings([{ key: SETTING_KEYS[name], value }])[name];
  await remote.save(SETTING_KEYS[name], clean);
  await saveLocalAppSettings(db, { ...(await loadAppSettings(db)), [name]: clean });
  return clean;
}

const missingTable = (m: string) => /relation .* does not exist|could not find the (table|function)/i.test(m);
const NOT_ADMIN = "Not saved: this account isn't an admin, or the setting is missing (run 0005_app_settings.sql).";
const rlsRefused = (e: { code?: string; message: string }) => e.code === '42501' || /row-level security/i.test(e.message);

export function supabaseSettingsRemote(sb: SupabaseClient): SettingsRemote {
  return {
    async fetch() {
      const { data, error } = await sb.from('app_settings').select('key, value');
      if (error && missingTable(error.message)) return [];
      if (error) throw new Error(error.message);
      return (data ?? []) as SettingRow[];
    },
    async isAdmin() {
      const { data, error } = await sb.rpc('is_admin');
      if (error && missingTable(error.message)) return false;
      if (error) throw new Error(error.message);
      return data === true;
    },
    async save(key, value) {
      // Update first: the row usually exists, and an update that a non-admin isn't
      // allowed to make matches no rows instead of erroring.
      const update = () => sb.from('app_settings').update({ value }).eq('key', key).select('key');
      const first = await update();
      if (first.error) throw new Error(first.error.message);
      if (first.data?.length) return;
      // No row yet (a setting newer than the migrations, like paid_features): add it.
      // The database lets only admins insert (0005_app_settings.sql).
      const added = await sb.from('app_settings').insert({ key, value }).select('key');
      if (added.error?.code === '23505') {
        // Another admin added it a moment ago: update theirs.
        const again = await update();
        if (again.error) throw new Error(again.error.message);
        if (again.data?.length) return;
        throw new Error(NOT_ADMIN);
      }
      if (added.error) throw new Error(rlsRefused(added.error) || missingTable(added.error.message) ? NOT_ADMIN : added.error.message);
      if (!added.data?.length) throw new Error(NOT_ADMIN);
    },
  };
}
