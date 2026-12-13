// The Plan screen's data and its two payment buttons.
// - Reads your plan, limits, today's use and Stripe link straight from Supabase
//   (row-level security lets you read only your own rows).
// - Upgrade / Manage ask the server (netlify/functions/billing.mts) for a Stripe
//   link, sending your login token; the server decides who you are.

import type { SupabaseClient } from '@supabase/supabase-js';
import { type BillingRow, type PlanLimitRow, type UsageRow, type UserPlanRow, utcDay } from '../domain/plan';
import { getSupabase } from './supabase';

const AI_URL = process.env.EXPO_PUBLIC_AI_URL;

export interface PlanData {
  plan: UserPlanRow | null;
  limits: PlanLimitRow[];
  usage: UsageRow[];
  billing: BillingRow | null;
}

export async function loadPlanData(sb: SupabaseClient, userId: string, now = new Date()): Promise<PlanData> {
  const [plan, limits, usage, billing] = await Promise.all([
    sb.from('user_plans').select('plan, paid_until').eq('user_id', userId).maybeSingle(),
    sb.from('plan_limits').select('plan, kind, daily_limit'),
    sb.from('usage_daily').select('kind, used').eq('user_id', userId).eq('day', utcDay(now)),
    // Missing until migration 0009 runs; treat that as "no subscription".
    sb.from('billing_customers').select('subscription_status, cancel_at_period_end, current_period_end').eq('user_id', userId).maybeSingle(),
  ]);
  if (plan.error) throw new Error(plan.error.message);
  return {
    plan: (plan.data as UserPlanRow | null) ?? null,
    limits: (limits.data as PlanLimitRow[] | null) ?? [],
    usage: (usage.data as UsageRow[] | null) ?? [],
    billing: billing.error ? null : ((billing.data as BillingRow | null) ?? null),
  };
}

/** Asks the server for a Stripe Checkout or Customer Portal link. */
export async function billingLink(action: 'checkout' | 'portal'): Promise<string> {
  if (!AI_URL) throw new Error('Payments need the hosted web app.');
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  if (!token) throw new Error('Sign in first (Taste → Household).');
  const res = await fetch(`${AI_URL.replace(/\/$/, '')}/billing/${action}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: '{}',
  });
  let body: { url?: string; error?: string } = {};
  try {
    body = await res.json();
  } catch {
    // Not JSON (e.g. the function isn't deployed); fall through to the message below.
  }
  if (!res.ok || !body.url) throw new Error(body.error ?? `Payments aren't available right now (${res.status}).`);
  return body.url;
}
