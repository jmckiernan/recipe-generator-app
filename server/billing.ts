// Selling the paid plan with Stripe: Checkout, the Customer Portal, and webhooks.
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
import { supabaseHeaders } from './limits.js';

// ---------- Plan from a subscription (pure) ----------

export type Plan = 'free' | 'paid';

export interface PlanUpdate {
  plan: Plan;
  /** ISO time the paid plan lapses back to free; null on free. */
  paidUntil: string | null;
}

const DAY = 86_400;
/** Renewal webhooks can land a little after the period ends; don't flicker to free. */
export const RENEWAL_SLACK_SECONDS = 1 * DAY;
/** After a failed payment, keep paid this long while Stripe retries the card. */
export const PAYMENT_GRACE_SECONDS = 3 * DAY;

const PAID_STATUSES = new Set(['active', 'trialing', 'past_due']);
export const isPaidStatus = (status: string) => PAID_STATUSES.has(status);

/** When the current billing period ends (it lives on the subscription items). */
export function periodEnd(sub: Stripe.Subscription): number | null {
  const ends = (sub.items?.data ?? []).map((i) => i.current_period_end).filter((n): n is number => typeof n === 'number');
  return ends.length ? Math.max(...ends) : null;
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/**
 * What user_plans should say for this subscription.
 * - active / trialing: paid until the period ends (plus a day of slack).
 *   Cancelling at period end keeps paid until then.
 * - past_due (a payment failed): paid for a short grace while Stripe retries,
 *   counted from when the event happened, never past the period end.
 * - anything else (canceled, unpaid, incomplete, paused): free.
 */
export function planFromSubscription(sub: Stripe.Subscription, eventCreated: number): PlanUpdate {
  const end = periodEnd(sub);
  if (sub.status === 'active' || sub.status === 'trialing') {
    return { plan: 'paid', paidUntil: end ? iso(end + RENEWAL_SLACK_SECONDS) : null };
  }
  if (sub.status === 'past_due') {
    const grace = eventCreated + PAYMENT_GRACE_SECONDS;
    return { plan: 'paid', paidUntil: iso(end ? Math.min(end + RENEWAL_SLACK_SECONDS, grace) : grace) };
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

export interface BillingStore {
  customerFor(userId: string): Promise<CustomerRow | null>;
  userForCustomer(customerId: string): Promise<string | null>;
  saveCustomer(row: CustomerRow): Promise<void>;
  setPlan(userId: string, update: PlanUpdate): Promise<void>;
}

/** Errors throw, so a webhook answers 500 and Stripe tries again later. */
export function supabaseBillingStore(url: string, key: string, fetcher: typeof fetch = fetch): BillingStore {
  const base = `${url.replace(/\/$/, '')}/rest/v1`;
  const headers = supabaseHeaders(key);
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetcher(`${base}/${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as object) },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) throw new Error(`Supabase ${path.split('?')[0]} ${res.status}: ${(await res.text()).slice(0, 200)}`);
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
  };
}

// ---------- Stripe calls ----------

/** The parts of the Stripe SDK we use (a real `new Stripe(key)` fits). */
export interface StripeApi {
  customers: { create(params: Stripe.CustomerCreateParams): Promise<{ id: string }> };
  checkout: { sessions: { create(params: Stripe.Checkout.SessionCreateParams): Promise<{ url: string | null }> } };
  billingPortal: { sessions: { create(params: Stripe.BillingPortal.SessionCreateParams): Promise<{ url: string }> } };
  subscriptions: { retrieve(id: string): Promise<Stripe.Subscription> };
  webhooks: { constructEvent(payload: string, header: string, secret: string): Stripe.Event };
}

export interface BillingDeps {
  stripe: StripeApi;
  store: BillingStore;
  /** STRIPE_PRICE_ID: the monthly price of the paid plan. */
  priceId: string;
  /** The site's address, for Checkout's return links, e.g. https://fridgechef.netlify.app */
  siteUrl: string;
}

export interface Reply {
  status: number;
  body: Record<string, unknown>;
}

const PLAN_PAGE = '/my-plan';
const idOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : (x?.id ?? null));

/** A Checkout Session (subscription mode) for the signed-in person. */
export async function createCheckout(deps: BillingDeps, user: { id: string; email: string }): Promise<Reply> {
  const { stripe, store } = deps;
  let row = await store.customerFor(user.id);
  if (row?.stripe_subscription_id && row.subscription_status && isPaidStatus(row.subscription_status)) {
    return { status: 409, body: { error: 'You already have the paid plan. Use "Manage subscription" to change it.' } };
  }
  if (!row) {
    const customer = await stripe.customers.create({
      ...(user.email ? { email: user.email } : {}),
      metadata: { supabase_user_id: user.id },
    });
    row = { user_id: user.id, stripe_customer_id: customer.id };
    await store.saveCustomer(row);
  }
  const site = deps.siteUrl.replace(/\/$/, '');
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: row.stripe_customer_id,
    client_reference_id: user.id,
    line_items: [{ price: deps.priceId, quantity: 1 }],
    subscription_data: { metadata: { supabase_user_id: user.id } },
    success_url: `${site}${PLAN_PAGE}?checkout=success`,
    cancel_url: `${site}${PLAN_PAGE}?checkout=cancelled`,
  });
  if (!session.url) return { status: 502, body: { error: 'Stripe did not return a checkout link.' } };
  return { status: 200, body: { url: session.url } };
}

/** A Customer Portal link, to cancel or update the card. */
export async function createPortal(deps: BillingDeps, user: { id: string }): Promise<Reply> {
  const row = await deps.store.customerFor(user.id);
  if (!row) return { status: 404, body: { error: 'No subscription found for this account.' } };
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
    console.warn(`billing: no FridgeChef user for subscription ${sub.id}`);
    return { status: 200, body: { received: true, ignored: 'unknown customer' } };
  }

  // An old subscription ending must not downgrade someone who has a newer, live one.
  const row = await deps.store.customerFor(userId);
  if (row?.stripe_subscription_id && row.stripe_subscription_id !== sub.id && !isPaidStatus(sub.status)) {
    return { status: 200, body: { received: true, ignored: 'older subscription' } };
  }

  const end = periodEnd(sub);
  await deps.store.saveCustomer({
    user_id: userId,
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.id,
    subscription_status: sub.status,
    cancel_at_period_end: Boolean(sub.cancel_at_period_end),
    current_period_end: end ? iso(end) : null,
  });
  const update = planFromSubscription(sub, event.created);
  await deps.store.setPlan(userId, update);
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
