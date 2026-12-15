// The Plan screen's data and its two payment buttons.
// - Reads your plan, limits, this period's use and Stripe link from Supabase:
//   my_plan() (migration 0014) for the plan and use, which also covers a Family
//   plan someone else in your household pays for; the tables directly before
//   0014 (row-level security lets you read only your own rows).
// - Upgrade / Manage ask the server (netlify/functions/billing.mts) for a Stripe
//   link, sending your login token; the server decides who you are.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  type BillingOptions,
  type BillingPeriod,
  type BillingRow,
  type MyPlan,
  refusalMessage,
  type PlanLimitRow,
  type Tier,
  type UsageRow,
  type UserPlanRow,
  utcDay,
} from '../domain/plan';
import { getSupabase } from './supabase';
import { t } from '../i18n';
import { track } from '../lib/analytics';

const AI_URL = process.env.EXPO_PUBLIC_AI_URL;

export interface PlanData {
  plan: UserPlanRow | null;
  limits: PlanLimitRow[];
  usage: UsageRow[];
  billing: BillingRow | null;
  /** A free week from an invite runs until then (referral_rewards); null if none or before 0012. */
  bonusUntil?: string | null;
  /** Paid time the admin gave runs until then (plan_grants); null if none or before 0016. */
  giftUntil?: string | null;
  /** Null before migration 0014 (or if it can't be read): the rows above decide. */
  myPlan: MyPlan | null;
}

export const isMyPlan = (x: unknown): x is MyPlan =>
  Boolean(x) && typeof (x as MyPlan).plan === 'string' && Array.isArray((x as MyPlan).usage);

const until = (r: { data: unknown; error: unknown }, column: string): string | null =>
  r.error ? null : (((r.data as Record<string, string | null> | null) ?? {})[column] ?? null);

export async function loadPlanData(sb: SupabaseClient, userId: string, now = new Date()): Promise<PlanData> {
  const [plan, limits, usage, billing, mine, reward, grant] = await Promise.all([
    sb.from('user_plans').select('plan, paid_until').eq('user_id', userId).maybeSingle(),
    // select('*'): plan_limits.period only exists after 0014.
    sb.from('plan_limits').select('*'),
    sb.from('usage_daily').select('kind, used').eq('user_id', userId).eq('day', utcDay(now)),
    // Missing until migration 0009 runs; treat that as "no subscription".
    sb.from('billing_customers').select('subscription_status, cancel_at_period_end, current_period_end').eq('user_id', userId).maybeSingle(),
    // Missing until migration 0014 runs.
    sb.rpc('my_plan'),
    // Missing until migrations 0012 and 0016 run: no free week, no gift. (my_plan() says
    // which one makes someone paid; these give the end dates.)
    sb.from('referral_rewards').select('bonus_until').eq('user_id', userId).maybeSingle(),
    sb.from('plan_grants').select('paid_until').eq('user_id', userId).maybeSingle(),
  ]);
  if (plan.error) throw new Error(plan.error.message);
  return {
    plan: (plan.data as UserPlanRow | null) ?? null,
    limits: (limits.data as PlanLimitRow[] | null) ?? [],
    usage: (usage.data as UsageRow[] | null) ?? [],
    billing: billing.error ? null : ((billing.data as BillingRow | null) ?? null),
    myPlan: !mine.error && isMyPlan(mine.data) ? mine.data : null,
    bonusUntil: until(reward, 'bonus_until'),
    giftUntil: until(grant, 'paid_until'),
  };
}

async function billingPost(action: 'checkout' | 'portal' | 'options', payload: object = {}): Promise<Response> {
  if (!AI_URL) throw new Error(t('account.errors.paymentsNeedWeb'));
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  if (!token) throw new Error(t('account.errors.signInFirst'));
  return fetch(`${AI_URL.replace(/\/$/, '')}/billing/${action}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** Monthly/yearly prices and the trial this person would get. Null if payments aren't reachable. */
export async function loadBillingOptions(): Promise<BillingOptions | null> {
  try {
    const res = await billingPost('options');
    if (!res.ok) return null;
    const body = (await res.json()) as BillingOptions;
    return body && typeof body.trialDays === 'number' ? body : null;
  } catch {
    return null;
  }
}

/** Asks the server for a Stripe Checkout or Customer Portal link. Checkout names a period and a plan, never a price. */
export async function billingLink(action: 'checkout' | 'portal', period: BillingPeriod = 'monthly', tier: Tier = 'individual'): Promise<string> {
  const res = await billingPost(action, action === 'checkout' ? { plan: period, tier } : {});
  let body: { url?: string; error?: string; code?: string } = {};
  try {
    body = (await res.json()) ?? {};
  } catch {
    // Not JSON (e.g. the function isn't deployed); fall through to the message below.
  }
  if (!res.ok || typeof body.url !== 'string' || !body.url) throw new Error(refusalMessage(res.status, body));
  if (action === 'checkout') track('checkout_started', { period, tier });

  return body.url;
}
