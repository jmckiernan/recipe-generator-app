// Free or paid (Individual or Family), so the app can show a lock on features the admin
// made paid (src/domain/features.ts) before someone taps them. Reads my_plan() from
// Supabase, like the Plan screen; before migration 0014, your own rows (user_plans,
// plan_grants for paid time the admin gave, and referral_rewards for a free week from an
// invite). Only for showing: the server checks the plan again on every request.

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useAppData } from '../state';
import { currentPlan, type PlanName, type UserPlanRow } from '../domain/plan';
import { featureLocked, type FeatureId } from '../domain/features';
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

/** Should this feature show a lock for you? (The admin made it paid, and you're on the free plan.) */
export function useFeatureLocked(id: FeatureId): boolean {
  const { appSettings } = useAppData();
  return featureLocked(appSettings.featureAccess, id, usePlan());
}
