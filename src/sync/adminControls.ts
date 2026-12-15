// What the Admin screens read and change in Supabase. Account actions (find
// someone, give paid time, reset today's limits, the activity log) go through
// admin-only database functions (supabase/migrations/0016_admin_controls.sql):
// each one checks app_admins itself and writes the activity log in the same step.
// Settings and daily limits are plain rows the database lets only admins change
// (0005 and 0016); triggers log those changes too.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ActivityEntry, UserDetail, UserHit } from '../domain/adminUsers';
import { getSupabase } from './supabase';
import { type SettingRow, supabaseSettingsRemote } from './appSettings';

export const RUN_0016 = 'This needs the newest database update: run supabase/migrations/0016_admin_controls.sql in the Supabase SQL Editor, then try again.';
const NOT_ADMIN = "Only the app's admin can do this. Sign in with your admin account.";

const missing = (m: string) => /could not find the (function|table)|does not exist|schema cache/i.test(m);

/** A friendlier message for what Supabase sends back. `run` says which update adds what's missing. */
export function adminError(e: { code?: string; message: string }, run = RUN_0016): Error {
  if (e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01' || missing(e.message)) return new Error(run);
  if (e.code === '42501' || /row-level security|permission denied/i.test(e.message)) return new Error(NOT_ADMIN);
  return new Error(e.message);
}

export function client(): SupabaseClient {
  const sb = getSupabase();
  if (!sb) throw new Error('Admin needs the hosted app (Supabase isn’t set up in this build).');
  return sb;
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw adminError(error);
  return data as T;
}

// ---------- People ----------

/** Search by part of an email or a whole account id; empty shows the newest 25. */
export const findUsers = (query: string) => rpc<UserHit[] | null>('admin_find_users', { p_query: query.trim() }).then((r) => r ?? []);

/** Everything about one account; null when there's no such account. */
export const userDetail = (id: string) => rpc<UserDetail | null>('admin_user_detail', { p_user: id });

/** Add paid time on top of whatever gift they already have. A blank note keeps the old one. */
export const giftPaid = (id: string, days: number, note: string) =>
  rpc<{ paid_until: string }>('admin_gift_paid', { p_user: id, p_days: days, p_note: note.trim() });

export const endGift = (id: string) => rpc<{ ended: boolean }>('admin_end_gift', { p_user: id });

export const endInviteTime = (id: string) => rpc<{ ended: boolean }>('admin_end_invite_time', { p_user: id });

/** Clear today's count for one kind, or every kind when `kind` is null. */
export const resetUsage = (id: string, kind: string | null) =>
  rpc<{ cleared: { kind: string; used: number }[] }>('admin_reset_usage', { p_user: id, p_kind: kind });

/** Newest first; pass the last id you have to get older entries. */
export const activityLog = (limit = 50, before?: number) =>
  rpc<ActivityEntry[] | null>('admin_activity_log', { p_limit: limit, p_before: before ?? null }).then((r) => r ?? []);

// ---------- Settings ----------

/** The saved settings rows, straight from Supabase (not the phone's 30-minute copy). */
export const loadSettingRows = (): Promise<SettingRow[]> => supabaseSettingsRemote(client()).fetch();

/** Save one setting for everyone. The server picks it up within a minute. */
export const saveSetting = (key: string, value: unknown) => supabaseSettingsRemote(client()).save(key, value);

// ---------- Daily limits ----------

export interface PlanLimit {
  plan: 'free' | 'paid' | 'family';
  kind: string;
  /** The limit for the row's period (named before monthly limits existed). */
  daily_limit: number;
  /** 'day' or 'month' (0014_family_plan.sql); missing before 0014. Saving never changes it. */
  period?: 'day' | 'month';
}

export async function loadPlanLimits(): Promise<PlanLimit[]> {
  // '*' so this still works on a database without the period column yet.
  const { data, error } = await client().from('plan_limits').select('*');
  if (error) throw adminError(error);
  return (data ?? []) as PlanLimit[];
}

/** The database allows 0 to 100,000. */
export const DAILY_LIMIT_RANGE = { min: 0, max: 100_000 };

export async function savePlanLimit({ plan, kind, daily_limit }: PlanLimit): Promise<void> {
  // Only the number: an existing row keeps its period, a new one starts as a daily limit.
  const { data, error } = await client().from('plan_limits').upsert({ plan, kind, daily_limit }, { onConflict: 'plan,kind' }).select('plan');
  if (error) throw adminError(error);
  // Refused by row-level security without an error (a non-admin, or 0016 not run yet).
  if (!data?.length) throw new Error("Not saved. Check you're signed in as the admin and that 0016_admin_controls.sql has been run in Supabase.");
}
