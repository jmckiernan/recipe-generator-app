// Free or paid (Individual or Family), so the app can show a lock on features the admin
// made paid (src/domain/features.ts) before someone taps them. Reads my_plan() from
// Supabase, like the Plan screen; before migration 0014, your own rows (user_plans,
// plan_grants for paid time the admin gave, and referral_rewards for a free week from an
// invite). Also your account's switches from Admin → People (my_account_flags(), 0019):
// a tester, or blocked from AI. Only for showing: the server checks again on every request.

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useAppData } from '../state';
import { currentPlan, type PlanName, type UserPlanRow } from '../domain/plan';
import { type AccountFlags, type FeatureBlock, featureBlock, type FeatureId } from '../domain/features';
import { isMyPlan } from './billing';
import { getSupabase } from './supabase';

/** How long a plan read stays good. Upgrading shows on the Plan screen at once (notePlan). */
const KEEP_MS = 5 * 60 * 1000;

let known: { userId: string; plan: PlanName; at: number } | undefined;
let loading: { userId: string; promise: Promise<void> } | undefined;
const listeners = new Set<() => void>();

/** Remember someone's plan (the Plan screen calls this after loading it) and update every lock. */
export function notePlan(userId: string, plan: PlanName, at = Date.now()): void {
  const changed = known?.userId !== userId || known.plan !== plan;
  known = { userId, plan, at };
  if (changed) listeners.forEach((l) => l());
}

/**
 * Your plan: my_plan() (migration 0014), which also sees a Family plan someone else in your
 * household pays for. Before 0014, your own rows. Throws when neither can be read.
 */
export async function loadPlanName(sb: SupabaseClient, userId: string, now = new Date()): Promise<PlanName> {
  const mine = await sb.rpc('my_plan');
  if (!mine.error && isMyPlan(mine.data)) return mine.data.plan;
  const [plan, reward, grant] = await Promise.all([
    sb.from('user_plans').select('plan, paid_until').eq('user_id', userId).maybeSingle(),
    // Missing until migration 0012 runs: no free week.
    sb.from('referral_rewards').select('bonus_until').eq('user_id', userId).maybeSingle(),
    // Missing until migration 0016 runs: no gift.
    sb.from('plan_grants').select('paid_until').eq('user_id', userId).maybeSingle(),
  ]);
  if (plan.error) throw new Error(plan.error.message);
  const bonusUntil = reward.error ? null : ((reward.data as { bonus_until?: string } | null)?.bonus_until ?? null);
  const giftUntil = grant.error ? null : ((grant.data as { paid_until?: string } | null)?.paid_until ?? null);
  return currentPlan(plan.data as UserPlanRow | null, bonusUntil, now, giftUntil);
}

function refresh(sb: SupabaseClient, userId: string): void {
  if (loading?.userId === userId) return;
  const promise = loadPlanName(sb, userId)
    .then((plan) => notePlan(userId, plan))
    .catch(() => {
      // Can't tell: no lock (the server still decides). Try again on the next screen.
    })
    .finally(() => {
      if (loading?.promise === promise) loading = undefined;
    });
  loading = { userId, promise };
}

/**
 * 'free', 'paid' or 'family'; undefined while loading, when it can't be read, or when the app has
 * no accounts (no Supabase: then nothing is locked, and the local server has no plans).
 * Signed out counts as free: the hosted server needs a sign-in for these features anyway.
 */
export function usePlan(): PlanName | undefined {
  const { household } = useAppData();
  const userId = household.session?.user.id;
  const [, rerender] = useState(0);

  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !userId) return;
    if (known?.userId === userId && Date.now() - known.at < KEEP_MS) return;
    refresh(sb, userId);
  }, [userId]);

  if (!getSupabase()) return undefined;
  if (!userId) return 'free';
  return known?.userId === userId ? known.plan : undefined;
}

// ---------- Your account's switches ----------

let flagsKnown: { userId: string; flags: AccountFlags | undefined; at: number } | undefined;
let flagsLoading: string | undefined;

/** my_account_flags() (0019); undefined when it can't be read (before 0019: no tester, no block). */
export async function loadAccountFlags(sb: SupabaseClient): Promise<AccountFlags | undefined> {
  const { data, error } = await sb.rpc('my_account_flags');
  if (error || !data || typeof data !== 'object') return undefined;
  const f = data as { tester?: unknown; ai_blocked?: unknown };
  return { tester: f.tester === true, aiBlocked: f.ai_blocked === true };
}

function refreshFlags(sb: SupabaseClient, userId: string): void {
  if (flagsLoading === userId) return;
  flagsLoading = userId;
  loadAccountFlags(sb)
    .catch(() => undefined)
    .then((flags) => {
      const changed = flagsKnown?.userId !== userId || JSON.stringify(flagsKnown.flags) !== JSON.stringify(flags);
      flagsKnown = { userId, flags, at: Date.now() };
      if (changed) listeners.forEach((l) => l());
    })
    .finally(() => {
      if (flagsLoading === userId) flagsLoading = undefined;
    });
}

/** Your switches from Admin → People; undefined while loading, signed out, or when they can't be read. */
export function useAccountFlags(): AccountFlags | undefined {
  const { household } = useAppData();
  const userId = household.session?.user.id;
  const [, rerender] = useState(0);

  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !userId) return;
    if (flagsKnown?.userId === userId && Date.now() - flagsKnown.at < KEEP_MS) return;
    refreshFlags(sb, userId);
  }, [userId]);

  return userId && flagsKnown?.userId === userId ? flagsKnown.flags : undefined;
}

/**
 * Why this feature is shut for you, if it is: switched off, blocked on your account,
 * testers only, or paid while you're on the free plan (src/domain/features.ts).
 */
export function useFeatureBlock(id: FeatureId): FeatureBlock | undefined {
  const { appSettings } = useAppData();
  return featureBlock(appSettings.featureAccess, appSettings.featureSwitches, id, usePlan(), useAccountFlags());
}

/** Should this feature show a lock for you? (Any reason in useFeatureBlock.) */
export function useFeatureLocked(id: FeatureId): boolean {
  return useFeatureBlock(id) !== undefined;
}

/**
 * Should links to this feature be left out for you? Only when there's nothing behind them:
 * switched off, or testers only and you're not (yet known as) a tester. A paid feature on
 * the free plan keeps its links: its page shows the lock and the way to the plans.
 */
export function useFeatureHidden(id: FeatureId): boolean {
  const why = useFeatureBlock(id);
  return why === 'off' || why === 'testers';
}
