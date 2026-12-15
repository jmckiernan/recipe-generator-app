// The Plan screen's data and its two payment buttons.
// - Reads your plan, limits, today's use and Stripe link straight from Supabase
//   (row-level security lets you read only your own rows).
// - Upgrade / Manage ask the server (netlify/functions/billing.mts) for a Stripe
//   link, sending your login token; the server decides who you are.

import type { SupabaseClient } from '@supabase/supabase-js';
import { type BillingOptions, type BillingPeriod, type BillingRow, type PlanLimitRow, type UsageRow, type UserPlanRow, utcDay } from '../domain/plan';
import { getSupabase } from './supabase';
import { t } from '../i18n';

const AI_URL = process.env.EXPO_PUBLIC_AI_URL;

export interface PlanData {
  plan: UserPlanRow | null;
  limits: PlanLimitRow[];
  usage: UsageRow[];
  billing: BillingRow | null;
  /** A free week from an invite runs until then (referral_rewards); null if none or before 0012. */
  bonusUntil?: string | null;
  /** Paid time the admin gave runs until then (plan_grants); null if none or before 0013. */
  giftUntil?: string | null;
}

const until = (r: { data: unknown; error: unknown }, column: string): string | null =>
  r.error ? null : (((r.data as Record<string, string | null> | null) ?? {})[column] ?? null);

export async function loadPlanData(sb: SupabaseClient, userId: string, now = new Date()): Promise<PlanData> {
  const [plan, limits, usage, billing, reward, grant] = await Promise.all([
    sb.from('user_plans').select('plan, paid_until').eq('user_id', userId).maybeSingle(),
    sb.from('plan_limits').select('plan, kind, daily_limit'),
    sb.from('usage_daily').select('kind, used').eq('user_id', userId).eq('day', utcDay(now)),
    // Missing until migration 0009 runs; treat that as "no subscription".
    sb.from('billing_customers').select('subscription_status, cancel_at_period_end, current_period_end').eq('user_id', userId).maybeSingle(),
    // Missing until migrations 0012 and 0013 run: no free week, no gift.
    sb.from('referral_rewards').select('bonus_until').eq('user_id', userId).maybeSingle(),
    sb.from('plan_grants').select('paid_until').eq('user_id', userId).maybeSingle(),
  ]);
  if (plan.error) throw new Error(plan.error.message);
  return {
    plan: (plan.data as UserPlanRow | null) ?? null,
    limits: (limits.data as PlanLimitRow[] | null) ?? [],
    usage: (usage.data as UsageRow[] | null) ?? [],
    billing: billing.error ? null : ((billing.data as BillingRow | null) ?? null),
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

/** Asks the server for a Stripe Checkout or Customer Portal link. Checkout names a period, never a price. */
export async function billingLink(action: 'checkout' | 'portal', period: BillingPeriod = 'monthly'): Promise<string> {
  const res = await billingPost(action, action === 'checkout' ? { plan: period } : {});
  let body: { url?: string; error?: string } = {};
  try {
    body = await res.json();
  } catch {
    // Not JSON (e.g. the function isn't deployed); fall through to the message below.
  }
  if (!res.ok || !body.url) throw new Error(body.error ?? t('account.errors.paymentsUnavailable', { status: res.status }));

  return body.url;
}
