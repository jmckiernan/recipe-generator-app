// App-wide settings an admin changes from the app (src/app/admin.tsx), stored in
// Supabase `app_settings` (supabase/migrations/0005_app_settings.sql). Every
// phone keeps a copy so the app works offline, and refreshes it at start and
// when it comes back to the front, at most every 30 minutes. Only admins can
// change them: the database enforces that, not the app.

import type { SupabaseClient } from '@supabase/supabase-js';
import { ENOUGH_GOOD_MATCHES } from '../domain/bankFirst';
import type { Db } from './localStore';
import { getSetting, setSetting } from './bank';

export interface AppSettings {
  /** Tonight offers AI ideas when fewer suggestions than this are good matches. */
  aiOfferMinGoodMatches: number;
}

export const DEFAULT_APP_SETTINGS: AppSettings = { aiOfferMinGoodMatches: ENOUGH_GOOD_MATCHES };

/** Server key and allowed range for each setting (the database checks the same range). */
export const SETTING_KEYS = { aiOfferMinGoodMatches: 'ai_offer_min_good_matches' } as const;
export const AI_OFFER_RANGE = { min: 0, max: 20 };

export interface SettingRow {
  key: string;
  value: unknown;
}

const LOCAL_KEY = 'app_settings';
const CHECKED_KEY = 'app_settings_checked_at';
const CHECK_EVERY_MS = 30 * 60 * 1000;

const wholeIn = (v: unknown, r: { min: number; max: number }): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= r.min && v <= r.max;

/** Settings from server rows; anything missing or out of range keeps its default. */
export function parseAppSettings(rows: SettingRow[]): AppSettings {
  const out = { ...DEFAULT_APP_SETTINGS };
  const ai = rows.find((r) => r.key === SETTING_KEYS.aiOfferMinGoodMatches)?.value;
  if (wholeIn(ai, AI_OFFER_RANGE)) out.aiOfferMinGoodMatches = ai;
  return out;
}

export async function loadAppSettings(db: Db): Promise<AppSettings> {
  const raw = await getSetting(db, LOCAL_KEY);
  if (!raw) return { ...DEFAULT_APP_SETTINGS };
  try {
    const saved = JSON.parse(raw) as Partial<AppSettings>;
    return parseAppSettings([{ key: SETTING_KEYS.aiOfferMinGoodMatches, value: saved.aiOfferMinGoodMatches }]);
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
  /** Change one setting (refused by the database unless you're an admin). */
  save(key: string, value: number): Promise<void>;
}

export async function appSettingsCheckDue(db: Db, now = new Date()): Promise<boolean> {
  const last = Date.parse((await getSetting(db, CHECKED_KEY)) ?? '');
  return Number.isNaN(last) || now.getTime() - last >= CHECK_EVERY_MS || now.getTime() < last;
}

/** Refresh the local copy. Returns true when something changed. */
export async function pullAppSettings(db: Db, remote: SettingsRemote, now = new Date()): Promise<boolean> {
  const before = await loadAppSettings(db);
  const next = parseAppSettings(await remote.fetch());
  await setSetting(db, CHECKED_KEY, now.toISOString());
  if (JSON.stringify(before) === JSON.stringify(next)) return false;
  await saveLocalAppSettings(db, next);
  return true;
}

/** Save a new value for everyone, then keep it locally too. */
export async function saveAiOfferMin(db: Db, remote: SettingsRemote, value: number): Promise<void> {
  if (!wholeIn(value, AI_OFFER_RANGE)) throw new Error(`Pick a whole number from ${AI_OFFER_RANGE.min} to ${AI_OFFER_RANGE.max}.`);
  await remote.save(SETTING_KEYS.aiOfferMinGoodMatches, value);
  await saveLocalAppSettings(db, { ...(await loadAppSettings(db)), aiOfferMinGoodMatches: value });
}

const missingTable = (m: string) => /relation .* does not exist|could not find the (table|function)/i.test(m);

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
      // Update, not upsert: the row exists from the migration, and an update
      // that a non-admin isn't allowed to make matches no rows instead of erroring.
      const { data, error } = await sb.from('app_settings').update({ value }).eq('key', key).select('key');
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("Not saved: this account isn't an admin, or the setting is missing (run 0005_app_settings.sql).");
    },
  };
}
