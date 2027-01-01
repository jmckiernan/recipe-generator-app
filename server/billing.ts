// Selling the paid plans with Stripe: Checkout, the Customer Portal, and webhooks.
// Two paid plans: Individual (user_plans.plan = 'paid') and Family ('family',
// migration 0014_family_plan.sql), told apart by the subscription's price.
// Used by netlify/functions/billing.mts. Everything that talks to Stripe or
// Supabase is passed in, so tests can use fakes (no Stripe calls in tests).
//
// How a plan gets set:
// - Checkout makes (or reuses) a Stripe customer for the signed-in person and
//   saves the link in public.billing_customers (migration 0009_billing.sql).
// - Each webhook event names a subscription. We fetch that subscription's
//   current state from Stripe and write user_plans from it. Because we always
//   write the latest state, handling an event twice, or out of order, gives the
//   same answer (idempotent).

import type Stripe from 'stripe';
import { type BillingSettings, DEFAULT_BILLING_SETTINGS } from './settings.js';
import { supabaseHeaders } from './supabaseKey.js';

// ---------- Plan from a subscription (pure) ----------

export type Plan = 'free' | 'paid' | 'family';

/** What someone buys: the Individual plan or the Family plan. */
export type Tier = 'individual' | 'family';

export interface PlanUpdate {
  plan: Plan;
  /** ISO time the paid plan lapses back to free; null on free. */
  paidUntil: string | null;
}

const DAY = 86_400;
/** Renewal webhooks can land a little after the period ends; don't flicker to free. */
export const RENEWAL_SLACK_SECONDS = 1 * DAY;
/**
 * After a failed payment, keep paid this long while Stripe retries the card: the
 * default, until a grace period is saved in Admin → Billing (app_settings 'billing_options').
 */
export const PAYMENT_GRACE_SECONDS = DEFAULT_BILLING_SETTINGS.graceDays * DAY;

const PAID_STATUSES = new Set(['active', 'trialing', 'past_due']);
export const isPaidStatus = (status: string) => PAID_STATUSES.has(status);

/** When the current billing period ends (it lives on the subscription items). */
export function periodEnd(sub: Stripe.Subscription): number | null {
  const ends = (sub.items?.data ?? []).map((i) => i.current_period_end).filter((n): n is number => typeof n === 'number');
  return ends.length ? Math.max(...ends) : null;
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/** Family if any of the subscription's prices is a Family price, else Individual. */
export function tierOfSubscription(sub: Stripe.Subscription, familyPriceIds: ReadonlySet<string>): Tier {
  const prices = (sub.items?.data ?? []).map((i) => idOf(i.price as string | { id: string } | null | undefined));
  return prices.some((id) => id && familyPriceIds.has(id)) ? 'family' : 'individual';
}

/**
 * What user_plans should say for this subscription.
 * - The plan is 'family' when it's for a Family price, otherwise 'paid'.
 * - active / trialing: paid until the period ends (plus a day of slack).
 *   Cancelling at period end keeps paid until then.
 * - past_due (a payment failed): paid for a short grace while Stripe retries,
 *   counted from when the event happened, never past the period end. 0 = free at once.
 * - anything else (canceled, unpaid, incomplete, paused): free.
 */
export function planFromSubscription(
  sub: Stripe.Subscription,
  eventCreated: number,
  familyPriceIds: ReadonlySet<string> = new Set(),
  graceSeconds = PAYMENT_GRACE_SECONDS,
): PlanUpdate {
  const end = periodEnd(sub);
  const plan: Plan = tierOfSubscription(sub, familyPriceIds) === 'family' ? 'family' : 'paid';
  if (sub.status === 'active' || sub.status === 'trialing') {
    return { plan, paidUntil: end ? iso(end + RENEWAL_SLACK_SECONDS) : null };
  }
  if (sub.status === 'past_due') {
    if (graceSeconds <= 0) return { plan: 'free', paidUntil: null };
    const grace = eventCreated + graceSeconds;
    return { plan, paidUntil: iso(end ? Math.min(end + RENEWAL_SLACK_SECONDS, grace) : grace) };
  }
  return { plan: 'free', paidUntil: null };
}

// ---------- Storage (Supabase, with the secret key) ----------

export interface CustomerRow {
  user_id: string;
  stripe_customer_id: string;
  stripe_subscription_id?: string | null;
  subscription_status?: string | null;
  cancel_at_period_end?: boolean;
  current_period_end?: string | null;
}

/** Which plan someone is on and why (plan_status() in 0014_family_plan.sql). */
export interface PlanStatus {
  plan: Plan;
  /** own | household (someone in their household pays for Family) | invite | none */
  source: string;
}

export interface BillingStore {
  customerFor(userId: string): Promise<CustomerRow | null>;
  userForCustomer(customerId: string): Promise<string | null>;
  saveCustomer(row: CustomerRow): Promise<void>;
  setPlan(userId: string, update: PlanUpdate): Promise<void>;
  /** Null when it can't be read (e.g. before migration 0014); missing = don't check. */
  planStatus?(userId: string): Promise<PlanStatus | null>;
}

/**
 * The account a Stripe event is about no longer exists (Admin → Delete account cancels
 * the subscription, and Stripe's news of it can arrive after the account is gone).
 */
export class AccountGoneError extends Error {
  constructor(userId: string) {
    super(`account ${userId} no longer exists`);
    this.name = 'AccountGoneError';
  }
}

/** A foreign-key failure: the row points at an account that was deleted. */
const accountGone = (status: number, text: string) => status === 409 && /"code"\s*:\s*"23503"/.test(text);

/** Errors throw, so a webhook answers 500 and Stripe tries again later (not for a deleted account: AccountGoneError). */
export function supabaseBillingStore(url: string, key: string, fetcher: typeof fetch = fetch): BillingStore {
  const base = `${url.replace(/\/$/, '')}/rest/v1`;
  const headers = supabaseHeaders(key);
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetcher(`${base}/${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as object) },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) {
      const text = await res.text();
      const userId = (init.body && typeof init.body === 'string' ? (JSON.parse(init.body) as { user_id?: string }).user_id : undefined) ?? '';
      if (userId && accountGone(res.status, text)) throw new AccountGoneError(userId);
      throw new Error(`Supabase ${path.split('?')[0]} ${res.status}: ${text.slice(0, 200)}`);
    }
    return res;
  };
  const upsert = (table: string, conflict: string, row: object) =>
    call(`${table}?on_conflict=${conflict}`, {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(row),
    });

  return {
    async customerFor(userId) {
      const res = await call(`billing_customers?select=*&user_id=eq.${encodeURIComponent(userId)}`);
      return ((await res.json()) as CustomerRow[])[0] ?? null;
    },
    async userForCustomer(customerId) {
      const res = await call(`billing_customers?select=user_id&stripe_customer_id=eq.${encodeURIComponent(customerId)}`);
      return ((await res.json()) as { user_id: string }[])[0]?.user_id ?? null;
    },
    async saveCustomer(row) {
      await upsert('billing_customers', 'user_id', { ...row, updated_at: new Date().toISOString() });
    },
    async setPlan(userId, u) {
      await upsert('user_plans', 'user_id', { user_id: userId, plan: u.plan, paid_until: u.paidUntil, updated_at: new Date().toISOString() });
    },
    async planStatus(userId) {
      try {
        const res = await call('rpc/plan_status', { method: 'POST', body: JSON.stringify({ p_user: userId }) });
        const r = (await res.json()) as Partial<PlanStatus> | null;
        return r && typeof r.plan === 'string' && typeof r.source === 'string' ? { plan: r.plan, source: r.source } : null;
      } catch (e) {
        console.warn('billing: could not read plan_status (has 0014_family_plan.sql been run?)', e instanceof Error ? e.message : e);
        return null;
      }
    },
  };
}

// ---------- Stripe calls ----------

/** The parts of the Stripe SDK we use (a real `new Stripe(key)` fits). */
export interface StripeApi {
  customers: { create(params: Stripe.CustomerCreateParams): Promise<{ id: string }> };
  checkout: { sessions: { create(params: Stripe.Checkout.SessionCreateParams): Promise<{ url: string | null }> } };
  billingPortal: { sessions: { create(params: Stripe.BillingPortal.SessionCreateParams): Promise<{ url: string }> } };
  subscriptions: { retrieve(id: string): Promise<Stripe.Subscription> };
  prices: { retrieve(id: string): Promise<Pick<Stripe.Price, 'id' | 'unit_amount' | 'currency' | 'recurring'>> };
  webhooks: { constructEvent(payload: string, header: string, secret: string): Stripe.Event };
}

export interface BillingDeps {
  stripe: StripeApi;
  store: BillingStore;
  /** STRIPE_PRICE_ID: the monthly price of the Individual plan. */
  priceId: string;
  /** STRIPE_PRICE_ID_YEARLY (optional): the Individual plan's yearly price. Unset = monthly only. */
  yearlyPriceId?: string;
  /** STRIPE_PRICE_ID_FAMILY (optional): the Family plan's monthly price. Unset = no Family plan. */
  familyPriceId?: string;
  /** STRIPE_PRICE_ID_FAMILY_YEARLY (optional): the Family plan's yearly price. */
  familyYearlyPriceId?: string;
  /** STRIPE_TRIAL_DAYS (optional): free-trial length for first-time subscribers. 0 = no trial. */
  trialDays?: number;
  /** The site's address, for Checkout's return links, e.g. https://fridgechef.netlify.app */
  siteUrl: string;
  /** Admin → Billing: which plans are offered, promotion codes, the grace period. Unset = the defaults. */
  settings?: BillingSettings;
}

export interface Reply {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Why a payment request was refused, by code. The app shows each in its own language
 * (account.billingErrors in src/i18n/locales/account.ts); the English is for older apps.
 */
export const BILLING_ERRORS = {
  choose_period: 'Choose "monthly" or "yearly".',
  choose_tier: 'Choose the Individual or the Family plan.',
  family_unavailable: 'The Family plan isn’t available right now.',
  yearly_unavailable: 'The yearly plan isn’t available right now. Choose monthly.',
  monthly_unavailable: 'The monthly plan isn’t available right now. Choose yearly.',
  already_paid: 'You already have the paid plan. Use "Manage subscription" to change it.',
  household_covers: 'Your household’s Family plan already covers you.',
  no_checkout_link: 'Stripe did not return a checkout link.',
  no_subscription: 'No subscription found for this account.',
  not_set_up: 'Payments are not set up yet.',
  sign_in: 'Sign in (Taste → Household) to upgrade.',
  failed: 'Something went wrong with payments. Try again in a minute.',
} as const;
export type BillingError = keyof typeof BILLING_ERRORS;

/** A refused request: its code, and the message in English. */
export const refusal = (status: number, code: BillingError): Reply => ({ status, body: { error: BILLING_ERRORS[code], code } });

const PLAN_PAGE = '/my-plan';
const idOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : (x?.id ?? null));

// ---------- Plans and trials ----------

export type BillingPeriod = 'monthly' | 'yearly';

/** Stripe allows trials of up to 730 days. */
export const MAX_TRIAL_DAYS = 730;

/** STRIPE_TRIAL_DAYS as a whole number of days; unset, 0 or anything odd means no trial. */
export function parseTrialDays(raw: string | undefined): number {
  const t = raw?.trim();
  if (!t) return 0;
  if (!/^\d+$/.test(t)) {
    console.warn(`billing: STRIPE_TRIAL_DAYS="${t.slice(0, 20)}" is not a whole number; no trial offered`);
    return 0;
  }
  return Math.min(Number(t), MAX_TRIAL_DAYS);
}

/** The Family plan's price ids, so webhooks can tell a Family subscription from an Individual one. */
export function familyPriceIds(deps: Pick<BillingDeps, 'familyPriceId' | 'familyYearlyPriceId'>): Set<string> {
  return new Set([deps.familyPriceId, deps.familyYearlyPriceId].filter((id): id is string => Boolean(id)));
}

/**
 * Which plan the app asked for: "individual" or "family". Missing means
 * Individual (older app versions don't send it); anything else is null.
 */
export function parseTier(body: unknown): Tier | null {
  const tier = body && typeof body === 'object' ? (body as { tier?: unknown }).tier : undefined;
  if (tier === undefined || tier === null) return 'individual';
  return tier === 'individual' || tier === 'family' ? tier : null;
}

/** The price for a plan and period, from the server's settings (never from the app). */
export function priceFor(deps: BillingDeps, tier: Tier, period: BillingPeriod): string | undefined {
  if (tier === 'family') return period === 'yearly' ? deps.familyYearlyPriceId : deps.familyPriceId;
  return period === 'yearly' ? deps.yearlyPriceId : deps.priceId;
}

/**
 * Which billing period the app asked for. Missing means monthly (older app
 * versions send `{}`); anything else that isn't "monthly"/"yearly" is null.
 * The app only ever names a period; the price id is chosen here.
 */
export function parsePeriod(body: unknown): BillingPeriod | null {
  const plan = body && typeof body === 'object' ? (body as { plan?: unknown }).plan : undefined;
  if (plan === undefined || plan === null) return 'monthly';
  return plan === 'monthly' || plan === 'yearly' ? plan : null;
}

/**
 * A free trial is for people who have never had a subscription. The webhook
 * records every subscription on billing_customers (id and status) and never
 * clears them, so a cancelled or lapsed subscriber can't get a second trial.
 * A row with only a customer id (opened Checkout, never finished) still qualifies.
 */
export function trialEligible(row: CustomerRow | null): boolean {
  return !row?.stripe_subscription_id && !row?.subscription_status;
}

/**
 * The free-trial length to offer: the one saved in Admin → Plans & limits
 * (app_settings 'trial_days', server/settings.ts), or STRIPE_TRIAL_DAYS until
 * one is saved.
 */
export function chooseTrialDays(saved: number | null, envRaw: string | undefined): number {
  if (saved !== null && Number.isInteger(saved) && saved >= 0) return Math.min(saved, MAX_TRIAL_DAYS);
  return parseTrialDays(envRaw);
}

/** The trial this person would get at Checkout, in days (0 = none). */
export function trialDaysFor(deps: Pick<BillingDeps, 'trialDays'>, row: CustomerRow | null): number {
  const days = deps.trialDays ?? 0;
  return days > 0 && trialEligible(row) ? days : 0;
}

/**
 * Which periods of a plan are on sale (Admin → Billing). Yearly needs its price
 * and the admin's yes; monthly stays on if nothing else of that plan would be.
 * The Family plan also needs STRIPE_PRICE_ID_FAMILY and the admin's yes, or
 * neither period is on sale.
 */
export function offeredPeriods(
  deps: Pick<BillingDeps, 'yearlyPriceId' | 'familyPriceId' | 'familyYearlyPriceId' | 'settings'>,
  tier: Tier = 'individual',
): { monthly: boolean; yearly: boolean; preferred: BillingPeriod } {
  const s = deps.settings ?? DEFAULT_BILLING_SETTINGS;
  const sold = tier === 'family' ? Boolean(deps.familyPriceId) && s.family : true;
  const yearly = sold && Boolean(tier === 'family' ? deps.familyYearlyPriceId : deps.yearlyPriceId) && s.yearly;
  const monthly = sold && (s.monthly || !yearly);
  return { monthly, yearly, preferred: yearly && (s.preferred === 'yearly' || !monthly) ? 'yearly' : 'monthly' };
}

/** How long a failed renewal keeps the paid plan, in seconds. */
export const graceSecondsFor = (deps: Pick<BillingDeps, 'settings'>) => (deps.settings ?? DEFAULT_BILLING_SETTINGS).graceDays * DAY;

/** A price as the Plan screen needs it (amounts in the currency's minor unit, e.g. cents). */
export interface PriceInfo {
  amount: number;
  currency: string;
  interval: 'day' | 'week' | 'month' | 'year';
  intervalCount: number;
}

const INTERVALS = new Set<string>(['day', 'week', 'month', 'year']);
const PRICE_CACHE_MS = 60 * 60 * 1000;
const priceCache = new Map<string, { at: number; info: PriceInfo | null }>();
/** Tests only. */
export const clearPriceCache = () => priceCache.clear();

/** Looks a price up in Stripe (cached for an hour per instance). Null if it can't be read. */
export async function priceInfo(stripe: StripeApi, id: string, now = Date.now()): Promise<PriceInfo | null> {
  const hit = priceCache.get(id);
  if (hit && now - hit.at < PRICE_CACHE_MS) return hit.info;
  let info: PriceInfo | null = null;
  try {
    const p = await stripe.prices.retrieve(id);
    const interval = String(p.recurring?.interval ?? '') as PriceInfo['interval'];
    if (typeof p.unit_amount === 'number' && p.recurring && INTERVALS.has(interval)) {
      info = { amount: p.unit_amount, currency: p.currency, interval, intervalCount: p.recurring.interval_count ?? 1 };
    }
  } catch (e) {
    console.warn(`billing: could not read price ${id}`, e instanceof Error ? e.message : e);
    return null; // don't cache failures
  }
  priceCache.set(id, { at: now, info });
  return info;
}

/**
 * What the Plan screen can offer this person: which periods exist, their
 * prices (when Stripe answers), and the free trial they'd get.
 */
export async function billingOptions(deps: BillingDeps, user: { id: string }): Promise<Reply> {
  const row = await deps.store.customerFor(user.id);
  const offer = offeredPeriods(deps);
  const fam = offeredPeriods(deps, 'family');
  const read = (on: boolean, id: string | undefined) => (on && id ? priceInfo(deps.stripe, id) : Promise.resolve(null));
  const [monthly, yearly, familyMonthly, familyYearly] = await Promise.all([
    read(offer.monthly, deps.priceId),
    read(offer.yearly, deps.yearlyPriceId),
    read(fam.monthly, deps.familyPriceId),
    read(fam.yearly, deps.familyYearlyPriceId),
  ]);
  return {
    status: 200,
    body: {
      monthly: { available: offer.monthly, price: monthly },
      yearly: { available: offer.yearly, price: yearly },
      preferred: offer.preferred,
      // The Family plan, when STRIPE_PRICE_ID_FAMILY is set and Admin → Billing sells it.
      family: {
        monthly: { available: fam.monthly, price: familyMonthly },
        yearly: { available: fam.yearly, price: familyYearly },
        preferred: fam.preferred,
      },
      trialDays: trialDaysFor(deps, row),
    },
  };
}

/** A Checkout Session (subscription mode) for the signed-in person. */
export async function createCheckout(
  deps: BillingDeps,
  user: { id: string; email: string },
  period: BillingPeriod | null = 'monthly',
  tier: Tier | null = 'individual',
): Promise<Reply> {
  const { stripe, store } = deps;
  if (period === null) return refusal(400, 'choose_period');
  if (tier === null) return refusal(400, 'choose_tier');
  const offer = offeredPeriods(deps, tier);
  if (tier === 'family' && !offer.monthly && !offer.yearly) return refusal(400, 'family_unavailable');
  const priceId = priceFor(deps, tier, period);
  if (!priceId || !offer[period]) return refusal(400, period === 'yearly' ? 'yearly_unavailable' : 'monthly_unavailable');
  let row = await store.customerFor(user.id);
  if (row?.stripe_subscription_id && row.subscription_status && isPaidStatus(row.subscription_status)) {
    return refusal(409, 'already_paid');
  }
  // Someone in their household already pays for Family, which covers them: don't charge twice.
  const status = store.planStatus ? await store.planStatus(user.id) : null;
  if (status?.source === 'household') {
    return refusal(409, 'household_covers');
  }
  if (!row) {
    const customer = await stripe.customers.create({
      ...(user.email ? { email: user.email } : {}),
      metadata: { supabase_user_id: user.id },
    });
    row = { user_id: user.id, stripe_customer_id: customer.id };
    await store.saveCustomer(row);
  }
  const trialDays = trialDaysFor(deps, row);
  const site = deps.siteUrl.replace(/\/$/, '');
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: row.stripe_customer_id,
    client_reference_id: user.id,
    line_items: [{ price: priceId, quantity: 1 }],
    subscription_data: {
      metadata: { supabase_user_id: user.id, plan: tier },
      ...(trialDays > 0
        ? {
            trial_period_days: trialDays,
            // Belt and braces: if a trial somehow ends with no card, cancel rather than bill nothing.
            trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
          }
        : {}),
    },
    // Card required up front, trial or not (Stripe's default, made explicit). Fewer
    // throwaway sign-ups, and the plan carries on after the trial without asking again.
    ...(trialDays > 0 ? { payment_method_collection: 'always' as const } : {}),
    // Admin → Billing: a "promotion code" box on Stripe's page (codes are made in Admin or Stripe).
    ...(deps.settings?.promoCodes ? { allow_promotion_codes: true } : {}),
    success_url: `${site}${PLAN_PAGE}?checkout=success`,
    cancel_url: `${site}${PLAN_PAGE}?checkout=cancelled`,
  });
  if (!session.url) return refusal(502, 'no_checkout_link');
  return { status: 200, body: { url: session.url } };
}

/** A Customer Portal link, to cancel or update the card. */
export async function createPortal(deps: BillingDeps, user: { id: string }): Promise<Reply> {
  const row = await deps.store.customerFor(user.id);
  if (!row) return refusal(404, 'no_subscription');
  const session = await deps.stripe.billingPortal.sessions.create({
    customer: row.stripe_customer_id,
    return_url: `${deps.siteUrl.replace(/\/$/, '')}${PLAN_PAGE}`,
  });
  return { status: 200, body: { url: session.url } };
}

// ---------- Webhooks ----------

export const HANDLED_EVENTS = [
  'checkout.session.completed',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.payment_failed',
] as const;

/** Which subscription (and customer, and maybe user) an event is about. */
export function eventTarget(event: Stripe.Event): { subscriptionId: string | null; customerId: string | null; userId: string | null } | null {
  switch (event.type) {
    case 'checkout.session.completed': {
      const s = event.data.object;
      if (s.mode !== 'subscription') return null;
      return { subscriptionId: idOf(s.subscription), customerId: idOf(s.customer), userId: s.client_reference_id ?? null };
    }
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const s = event.data.object;
      return { subscriptionId: s.id, customerId: idOf(s.customer), userId: s.metadata?.supabase_user_id ?? null };
    }
    case 'invoice.payment_failed': {
      const inv = event.data.object;
      const sub = inv.parent?.subscription_details?.subscription;
      return { subscriptionId: idOf(sub), customerId: idOf(inv.customer), userId: null };
    }
    default:
      return null;
  }
}

/** Apply one verified event. Safe to run again for the same event. */
export async function applyEvent(deps: BillingDeps, event: Stripe.Event): Promise<Reply> {
  const target = eventTarget(event);
  if (!target?.subscriptionId) return { status: 200, body: { received: true, ignored: event.type } };

  // Always read the subscription as it is now, not as it was when the event was sent.
  const sub = await deps.stripe.subscriptions.retrieve(target.subscriptionId);
  const customerId = idOf(sub.customer) ?? target.customerId;
  const userId =
    sub.metadata?.supabase_user_id || target.userId || (customerId ? await deps.store.userForCustomer(customerId) : null);
  if (!userId || !customerId) {
    // Not one of ours (or made outside the app). Nothing to update; don't make Stripe retry.
    console.warn(`billing: no Already Dinner user for subscription ${sub.id}`);
    return { status: 200, body: { received: true, ignored: 'unknown customer' } };
  }

  // An old subscription ending must not downgrade someone who has a newer, live one.
  const row = await deps.store.customerFor(userId);
  if (row?.stripe_subscription_id && row.stripe_subscription_id !== sub.id && !isPaidStatus(sub.status)) {
    return { status: 200, body: { received: true, ignored: 'older subscription' } };
  }

  const end = periodEnd(sub);
  const update = planFromSubscription(sub, event.created, familyPriceIds(deps), graceSecondsFor(deps));
  try {
    await deps.store.saveCustomer({
      user_id: userId,
      stripe_customer_id: customerId,
      stripe_subscription_id: sub.id,
      subscription_status: sub.status,
      cancel_at_period_end: Boolean(sub.cancel_at_period_end),
      current_period_end: end ? iso(end) : null,
    });
    await deps.store.setPlan(userId, update);
  } catch (e) {
    // The account was deleted (Admin → Delete account): nothing to update, and no retries.
    if (e instanceof AccountGoneError) return { status: 200, body: { received: true, ignored: 'account deleted' } };
    throw e;
  }
  return { status: 200, body: { received: true, plan: update.plan } };
}

/** Verify Stripe's signature on the raw body, then apply the event. */
export async function handleWebhook(deps: BillingDeps, rawBody: string, signature: string | null, secret: string): Promise<Reply> {
  if (!signature) return { status: 400, body: { error: 'Missing Stripe-Signature header' } };
  let event: Stripe.Event;
  try {
    event = deps.stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch {
    return { status: 400, body: { error: 'Invalid signature' } };
  }
  return applyEvent(deps, event);
}
