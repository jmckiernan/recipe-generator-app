// Admin → Revenue and Admin → Billing (netlify/functions/admin.mts):
//   GET  /api/admin/revenue            money and subscriptions from Stripe (kept 2 minutes; ?fresh=1 skips that)
//   GET  /api/admin/billing            the Stripe setup (never a key) and the promotion codes
//   GET  /api/admin/payments?user=ID   one person's payments, for support
//   POST /api/admin/promo              make a promotion code, or turn one on or off
//
// Security (the same rules as server/adminStats.ts):
// - Who is calling comes from their Supabase login token, never from the request body.
// - They must be listed in app_admins, checked on the server on every request.
//   If that can't be read, nobody is admin.
// - Keys stay in Netlify. Answers only say whether each one is set, and whether
//   Stripe is in test or live mode (from the key's prefix).
// - Promotion code changes are written to the activity log (admin_activity, 0016).
//
// Everything Stripe-side is passed in, so tests use fakes (no Stripe calls in tests).
// Prices are not changed here: they stay in Stripe and STRIPE_PRICE_ID(_YEARLY).

import type Stripe from 'stripe';
import { signedInUser } from './auth.js';
import { isAdmin, type Metric, type Reader, supabaseReader } from './adminStats.js';
import { familyPriceIds, HANDLED_EVENTS, type PriceInfo, periodEnd, tierOfSubscription } from './billing.js';
import { type CacheStore, memoryCache } from './limits.js';
import { supabaseHeaders } from './supabaseKey.js';

const DAY = 86_400;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRIPE_ID = /^[A-Za-z]{2,6}_[A-Za-z0-9]{1,250}$/;

// ---------- The parts of Stripe we use (a real `new Stripe(key)` fits) ----------

export interface Page<T> {
  data: T[];
  has_more: boolean;
}

export interface AdminStripeApi {
  subscriptions: { list(params: Stripe.SubscriptionListParams): Promise<Page<Stripe.Subscription>> };
  invoices: { list(params: Stripe.InvoiceListParams): Promise<Page<Stripe.Invoice>> };
  refunds: { list(params: Stripe.RefundListParams): Promise<Page<Stripe.Refund>> };
  charges: { list(params: Stripe.ChargeListParams): Promise<Page<Stripe.Charge>> };
  coupons: {
    list(params: Stripe.CouponListParams): Promise<Page<Stripe.Coupon>>;
    create(params: Stripe.CouponCreateParams): Promise<Stripe.Coupon>;
    del(id: string): Promise<unknown>;
  };
  promotionCodes: {
    list(params: Stripe.PromotionCodeListParams): Promise<Page<Stripe.PromotionCode>>;
    create(params: Stripe.PromotionCodeCreateParams): Promise<Stripe.PromotionCode>;
    update(id: string, params: Stripe.PromotionCodeUpdateParams): Promise<Stripe.PromotionCode>;
  };
  webhookEndpoints: { list(params: Stripe.WebhookEndpointListParams): Promise<Page<Stripe.WebhookEndpoint>> };
  prices: { retrieve(id: string): Promise<Pick<Stripe.Price, 'id' | 'unit_amount' | 'currency' | 'recurring' | 'active'>> };
}

/** Every page of a Stripe list, up to a cap (then `truncated`). */
export async function listAll<T extends { id: string }>(
  list: (startingAfter: string | undefined) => Promise<Page<T>>,
  maxPages = 20,
): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  let after: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page = await list(after);
    items.push(...page.data);
    if (!page.has_more || page.data.length === 0) return { items, truncated: false };
    after = page.data[page.data.length - 1].id;
  }
  return { items, truncated: true };
}

// ---------- Test or live, and links into Stripe's dashboard ----------

export type StripeMode = 'test' | 'live' | 'unknown';

/** From the key's prefix only; the key itself never leaves the server. Null = no key. */
export function keyMode(key: string | undefined): StripeMode | null {
  if (!key) return null;
  if (/^(sk|rk)_test_/.test(key)) return 'test';
  if (/^(sk|rk)_live_/.test(key)) return 'live';
  return 'unknown';
}

export type DashboardPage = 'customers' | 'invoices' | 'subscriptions' | 'payments' | 'coupons' | 'webhooks';

export function dashboardUrl(mode: StripeMode | null, page: DashboardPage, id?: string): string {
  return `https://dashboard.stripe.com/${mode === 'test' ? 'test/' : ''}${page}${id ? `/${encodeURIComponent(id)}` : ''}`;
}

// ---------- Money ----------

/** Amounts by currency (lower case), in the currency's smallest unit, e.g. cents. */
export type Money = Record<string, number>;

const addTo = (m: Money, currency: string | null | undefined, amount: number) => {
  if (!currency || !Number.isFinite(amount)) return;
  const c = currency.toLowerCase();
  m[c] = (m[c] ?? 0) + amount;
};
const whole = (m: Money): Money => Object.fromEntries(Object.entries(m).map(([c, a]) => [c, Math.round(a)]));

const PER_MONTH: Record<string, number> = { day: 365 / 12, week: 52 / 12, month: 1, year: 1 / 12 };

export type PlanPeriod = 'monthly' | 'yearly' | 'other';

/** What one subscription bills each time (all its items), the same per month, and which plan it is. */
export function billOf(sub: Stripe.Subscription): { amount: number; perMonth: number; currency: string; period: PlanPeriod } | null {
  let amount = 0;
  let perMonth = 0;
  let currency = sub.currency ?? '';
  let period: PlanPeriod = 'other';
  let any = false;
  for (const item of sub.items?.data ?? []) {
    const price = item.price;
    const rec = price?.recurring;
    if (!price || !rec || typeof price.unit_amount !== 'number') continue;
    const each = price.unit_amount * (item.quantity ?? 1);
    amount += each;
    perMonth += (each * (PER_MONTH[rec.interval] ?? 0)) / (rec.interval_count || 1);
    currency = price.currency;
    if (rec.interval_count === 1 && rec.interval === 'month') period = 'monthly';
    else if (rec.interval_count === 1 && rec.interval === 'year') period = 'yearly';
    any = true;
  }
  return any ? { amount, perMonth, currency, period } : null;
}

/** A bill after the subscription's current discounts (coupons looked up by id when not expanded). */
export function afterDiscounts(
  amount: number,
  currency: string,
  discounts: Array<string | Stripe.Discount> | null | undefined,
  coupons: Map<string, Stripe.Coupon>,
  nowSec: number,
): number {
  let out = amount;
  for (const d of discounts ?? []) {
    if (typeof d === 'string') continue;
    if (d.end && d.end <= nowSec) continue;
    const c = d.source?.coupon;
    const coupon = typeof c === 'string' ? coupons.get(c) : c;
    if (!coupon) continue;
    if (coupon.percent_off) out -= (out * coupon.percent_off) / 100;
    else if (coupon.amount_off && coupon.currency?.toLowerCase() === currency.toLowerCase()) out -= coupon.amount_off;
  }
  return Math.max(0, out);
}

// ---------- Subscriptions → the numbers ----------

const LIVE = new Set(['active', 'trialing', 'past_due']);
const NEVER_STARTED = new Set(['incomplete', 'incomplete_expired']);

export type TrialOutcome = 'paid' | 'didNotPay' | 'waiting';

/**
 * How a finished trial turned out (approximate; Stripe keeps no "converted" flag):
 * - still active, or ended well after the trial without a failed first payment: paid
 * - ended at the trial's end, or cancelled because the first payment failed: didn't pay
 * - payment being retried (past_due / unpaid), or the trial was extended: waiting
 */
export function trialOutcome(sub: Stripe.Subscription): TrialOutcome {
  const end = sub.trial_end ?? 0;
  if (sub.status === 'active') return 'paid';
  if (sub.ended_at) {
    if (sub.ended_at <= end + DAY) return 'didNotPay';
    if (sub.cancellation_details?.reason === 'payment_failed' && sub.ended_at <= end + 35 * DAY) return 'didNotPay';
    return 'paid';
  }
  if (sub.status === 'past_due' || sub.status === 'unpaid' || sub.status === 'trialing' || sub.status === 'incomplete') return 'waiting';
  return 'didNotPay';
}

export interface RevenueNumbers {
  /** Monthly recurring revenue: active and past-due subscriptions, after discounts (yearly ÷ 12). */
  mrr: Money;
  /** Subscriptions by status right now. */
  paying: number;
  trialing: number;
  pastDue: number;
  unpaid: number;
  /** Still running but set to cancel (at the period end or a date). */
  cancelling: number;
  /** Running subscriptions (paying, trial or payment trouble) by billing period. */
  plans: Record<PlanPeriod, number>;
  /** Of those, how many are on the Family plan (a Family price; 0 when there's none). */
  family: number;
  last30: { started: number; trialsStarted: number; ended: number };
  /** Of the subscriptions paying 30 days ago, how many have ended since. */
  churn: { payingAtStart: number; left: number };
  /** Trials that ended in the last 90 days, and how they turned out. */
  trials90: { ended: number; paid: number; didNotPay: number; waiting: number };
}

export function revenueNumbers(
  subs: Stripe.Subscription[],
  coupons: Map<string, Stripe.Coupon>,
  now: Date,
  familyPriceIds: ReadonlySet<string> = new Set(),
): RevenueNumbers {
  const nowSec = Math.floor(now.getTime() / 1000);
  const d30 = nowSec - 30 * DAY;
  const d90 = nowSec - 90 * DAY;
  const mrr: Money = {};
  const n: RevenueNumbers = {
    mrr,
    paying: 0,
    trialing: 0,
    pastDue: 0,
    unpaid: 0,
    cancelling: 0,
    plans: { monthly: 0, yearly: 0, other: 0 },
    family: 0,
    last30: { started: 0, trialsStarted: 0, ended: 0 },
    churn: { payingAtStart: 0, left: 0 },
    trials90: { ended: 0, paid: 0, didNotPay: 0, waiting: 0 },
  };
  for (const sub of subs) {
    if (NEVER_STARTED.has(sub.status)) continue;
    const bill = billOf(sub);
    if (sub.status === 'active' || sub.status === 'past_due') {
      if (bill && bill.amount > 0) {
        const ratio = afterDiscounts(bill.amount, bill.currency, sub.discounts, coupons, nowSec) / bill.amount;
        addTo(mrr, bill.currency, bill.perMonth * ratio);
      }
    }
    if (sub.status === 'active') n.paying++;
    else if (sub.status === 'trialing') n.trialing++;
    else if (sub.status === 'past_due') n.pastDue++;
    else if (sub.status === 'unpaid') n.unpaid++;
    if (LIVE.has(sub.status)) {
      if (sub.cancel_at_period_end || sub.cancel_at) n.cancelling++;
      n.plans[bill?.period ?? 'other']++;
      if (familyPriceIds.size && tierOfSubscription(sub, familyPriceIds) === 'family') n.family++;
    }

    if (sub.created >= d30) n.last30.started++;
    if (sub.trial_start && sub.trial_start >= d30) n.last30.trialsStarted++;
    if (sub.ended_at && sub.ended_at >= d30 && sub.ended_at <= nowSec) n.last30.ended++;

    // Paying 30 days ago: past any trial by then, not ended by then, and not a trial that never paid.
    const paidFrom = sub.trial_end ?? sub.start_date ?? sub.created;
    const neverPaid = Boolean(sub.trial_end) && sub.ended_at !== null && trialOutcome(sub) === 'didNotPay';
    if (paidFrom <= d30 && (!sub.ended_at || sub.ended_at > d30) && !neverPaid) {
      n.churn.payingAtStart++;
      if (sub.ended_at && sub.ended_at <= nowSec) n.churn.left++;
    }

    if (sub.trial_end && sub.trial_end >= d90 && sub.trial_end <= nowSec) {
      n.trials90.ended++;
      n.trials90[trialOutcome(sub)]++;
    }
  }
  n.mrr = whole(mrr);
  return n;
}

// ---------- Money collected ----------

export interface Collected {
  /** Paid invoices, by month (UTC), oldest first, this month last. */
  byMonth: { month: string; amount: Money }[];
  last30: Money;
  refunded30: Money;
}

const monthOf = (sec: number) => iso(sec).slice(0, 7);

/** The first second of the month `back` months before now's month (UTC). */
export function monthStart(now: Date, back: number): number {
  return Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1) / 1000);
}

export function collected(invoices: Stripe.Invoice[], refunds: Stripe.Refund[], now: Date, months = 6): Collected {
  const nowSec = Math.floor(now.getTime() / 1000);
  const d30 = nowSec - 30 * DAY;
  const keys = Array.from({ length: months }, (_, i) => monthOf(monthStart(now, months - 1 - i)));
  const byMonth = new Map<string, Money>(keys.map((k) => [k, {}]));
  const last30: Money = {};
  for (const inv of invoices) {
    if (inv.status !== 'paid' || !(inv.amount_paid > 0)) continue;
    const at = inv.status_transitions?.paid_at ?? inv.created;
    const m = byMonth.get(monthOf(at));
    if (m) addTo(m, inv.currency, inv.amount_paid);
    if (at >= d30) addTo(last30, inv.currency, inv.amount_paid);
  }
  const refunded30: Money = {};
  for (const r of refunds) {
    if (r.created >= d30 && (r.status === 'succeeded' || r.status === 'pending')) addTo(refunded30, r.currency, r.amount);
  }
  return { byMonth: keys.map((month) => ({ month, amount: byMonth.get(month)! })), last30, refunded30 };
}

// ---------- People to look at ----------

export interface FailedPayment {
  invoiceId: string;
  customerId: string | null;
  /** The Already Dinner account, when billing_customers knows this customer. */
  userId: string | null;
  email: string | null;
  name: string | null;
  /** Still owed, in the smallest unit. */
  amount: number;
  currency: string;
  attempts: number;
  /** When Stripe tries the card again; null = no more tries planned. */
  nextTry: string | null;
  billedAt: string;
  subscriptionStatus: string | null;
  link: string;
}

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === 'string' ? x : (x?.id ?? null));

/** Open invoices Stripe has tried and failed to charge, newest first. */
export function failedPayments(
  open: Stripe.Invoice[],
  users: Map<string, string>,
  statusOf: Map<string, string>,
  mode: StripeMode | null,
): FailedPayment[] {
  return open
    .filter((inv) => inv.status === 'open' && inv.attempt_count > 0 && inv.amount_remaining > 0)
    .sort((a, b) => b.created - a.created)
    .map((inv) => {
      const customerId = idOf(inv.customer);
      const subId = idOf(inv.parent?.subscription_details?.subscription);
      return {
        invoiceId: inv.id ?? '',
        customerId,
        userId: customerId ? (users.get(customerId) ?? null) : null,
        email: inv.customer_email ?? null,
        name: inv.customer_name ?? null,
        amount: inv.amount_remaining,
        currency: inv.currency,
        attempts: inv.attempt_count,
        nextTry: inv.next_payment_attempt ? iso(inv.next_payment_attempt) : null,
        billedAt: iso(inv.created),
        subscriptionStatus: subId ? (statusOf.get(subId) ?? null) : null,
        link: dashboardUrl(mode, 'invoices', inv.id ?? undefined),
      };
    });
}

export interface Cancelling {
  subscriptionId: string;
  customerId: string | null;
  userId: string | null;
  email: string | null;
  /** When it stops; null if Stripe gave no date. */
  endsAt: string | null;
  period: PlanPeriod;
  link: string;
}

/** Subscriptions still running but set to cancel, ending soonest first. */
export function cancellingSoon(subs: Stripe.Subscription[], users: Map<string, string>, mode: StripeMode | null): Cancelling[] {
  return subs
    .filter((s) => LIVE.has(s.status) && (s.cancel_at_period_end || s.cancel_at))
    .map((s) => {
      const customerId = idOf(s.customer as string | { id: string } | null);
      const customer = typeof s.customer === 'object' && s.customer && !('deleted' in s.customer && s.customer.deleted) ? (s.customer as Stripe.Customer) : null;
      const end = s.cancel_at ?? periodEnd(s);
      return {
        subscriptionId: s.id,
        customerId,
        userId: customerId ? (users.get(customerId) ?? null) : null,
        email: customer?.email ?? null,
        endsAt: end ? iso(end) : null,
        period: billOf(s)?.period ?? 'other',
        link: dashboardUrl(mode, 'subscriptions', s.id),
      };
    })
    .sort((a, b) => (a.endsAt ?? '9').localeCompare(b.endsAt ?? '9'));
}

/** Already Dinner accounts for these Stripe customers (billing_customers, read with the secret key). */
export async function usersFor(reader: Reader, customerIds: (string | null)[]): Promise<Map<string, string>> {
  const ids = [...new Set(customerIds.filter((id): id is string => Boolean(id && STRIPE_ID.test(id))))];
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    try {
      const rows = await reader.rows<{ user_id: string; stripe_customer_id: string }>(
        'billing_customers',
        `select=user_id,stripe_customer_id&stripe_customer_id=in.(${ids.slice(i, i + 100).join(',')})`,
      );
      for (const r of rows) out.set(r.stripe_customer_id, r.user_id);
    } catch (e) {
      console.warn('admin billing: could not match Stripe customers to accounts', e instanceof Error ? e.message : e);
      return out;
    }
  }
  return out;
}

// ---------- The revenue page ----------

export interface Revenue {
  generatedAt: string;
  cacheSeconds: number;
  mode: StripeMode | null;
  numbers: Metric<RevenueNumbers>;
  collected: Metric<Collected>;
  failed: Metric<FailedPayment[]>;
  cancelling: Metric<Cancelling[]>;
  /** A Stripe list was longer than we read; the numbers cover the newest part. */
  truncated: boolean;
}

export const REVENUE_CACHE_MS = 2 * 60_000;

const stripeMessage = (e: unknown): string | null => {
  if (!e || typeof e !== 'object') return null;
  const o = e as { type?: unknown; message?: unknown };
  return typeof o.type === 'string' && o.type.startsWith('Stripe') && typeof o.message === 'string' ? o.message : null;
};

async function part<T>(what: string, work: () => Promise<T>): Promise<Metric<T>> {
  try {
    return { value: await work() };
  } catch (e) {
    console.error(`admin billing: ${what}`, e);
    const msg = stripeMessage(e);
    return { value: null, note: `Couldn’t read ${what} from Stripe${msg ? `: ${msg}` : '.'}` };
  }
}

export async function computeRevenue(
  stripe: AdminStripeApi,
  reader: Reader,
  now: Date,
  mode: StripeMode | null,
  familyPriceIds: ReadonlySet<string> = new Set(),
): Promise<Revenue> {
  const nowSec = Math.floor(now.getTime() / 1000);
  let truncated = false;
  const cut = <T>(r: { items: T[]; truncated: boolean }) => {
    if (r.truncated) truncated = true;
    return r.items;
  };

  const subsP = listAll<Stripe.Subscription>((after) =>
    stripe.subscriptions.list({ status: 'all', limit: 100, expand: ['data.discounts', 'data.customer'], ...(after ? { starting_after: after } : {}) }),
  ).then(cut);
  const couponsP = listAll<Stripe.Coupon>((after) => stripe.coupons.list({ limit: 100, ...(after ? { starting_after: after } : {}) }), 5)
    .then(cut)
    .catch(() => [] as Stripe.Coupon[]);
  const paidP = listAll<Stripe.Invoice & { id: string }>(
    (after) =>
      stripe.invoices.list({ status: 'paid', created: { gte: monthStart(now, 5) }, limit: 100, ...(after ? { starting_after: after } : {}) }) as Promise<
        Page<Stripe.Invoice & { id: string }>
      >,
  ).then(cut);
  const refundsP = listAll<Stripe.Refund>((after) => stripe.refunds.list({ created: { gte: nowSec - 30 * DAY }, limit: 100, ...(after ? { starting_after: after } : {}) }), 5).then(cut);
  const openP = listAll<Stripe.Invoice & { id: string }>(
    (after) => stripe.invoices.list({ status: 'open', limit: 100, ...(after ? { starting_after: after } : {}) }) as Promise<Page<Stripe.Invoice & { id: string }>>,
    5,
  ).then(cut);

  const subsPart = await part('subscriptions', () => subsP);
  const subs = subsPart.value ?? [];
  const numbers: Metric<RevenueNumbers> = subsPart.value
    ? { value: revenueNumbers(subs, new Map((await couponsP).map((c) => [c.id, c])), now, familyPriceIds) }
    : { value: null, note: subsPart.note };

  const collectedPart = await part('payments', async () => collected(await paidP, await refundsP, now));
  const openPart = await part('open invoices', () => openP);
  const cancellingRaw = subs.filter((s) => LIVE.has(s.status) && (s.cancel_at_period_end || s.cancel_at));
  const users = await usersFor(reader, [
    ...(openPart.value ?? []).map((i) => idOf(i.customer)),
    ...cancellingRaw.map((s) => idOf(s.customer as string | { id: string } | null)),
  ]);
  const statusOf = new Map(subs.map((s) => [s.id, s.status as string]));

  return {
    generatedAt: now.toISOString(),
    cacheSeconds: REVENUE_CACHE_MS / 1000,
    mode,
    numbers,
    collected: collectedPart,
    failed: openPart.value ? { value: failedPayments(openPart.value, users, statusOf, mode) } : { value: null, note: openPart.note },
    cancelling: subsPart.value ? { value: cancellingSoon(cancellingRaw, users, mode) } : { value: null, note: subsPart.note },
    truncated,
  };
}

// ---------- The Stripe setup ----------

export interface PriceCheck {
  /** STRIPE_PRICE_ID(_YEARLY); price ids aren't secret. Null = not set. */
  id: string | null;
  price: PriceInfo | null;
  /** False: the price is archived in Stripe, so Checkout will fail. */
  active: boolean | null;
  note?: string;
}

export interface WebhookCheck {
  url: string;
  enabled: boolean;
  /** Events the app needs that this endpoint doesn't send. */
  missingEvents: string[];
}

export interface StripeSetup {
  secretKey: { set: boolean; mode: StripeMode | null };
  webhookSecret: boolean;
  monthlyPrice: PriceCheck;
  yearlyPrice: PriceCheck;
  /** The Family plan's prices (STRIPE_PRICE_ID_FAMILY, …_YEARLY); id null = not set. */
  familyPrice: PriceCheck;
  familyYearlyPrice: PriceCheck;
  /** STRIPE_TRIAL_DAYS (used until a trial is saved under Plans & limits). */
  trialEnvDays: number;
  /** Where Stripe should send events. */
  webhookUrl: string | null;
  /** The endpoint in Stripe that sends to /api/billing/webhook; null value = none found. */
  webhook: Metric<WebhookCheck | null>;
}

const INTERVALS = new Set(['day', 'week', 'month', 'year']);

async function checkPrice(stripe: AdminStripeApi | null, id: string | undefined): Promise<PriceCheck> {
  if (!id) return { id: null, price: null, active: null };
  if (!stripe) return { id, price: null, active: null };
  try {
    const p = await stripe.prices.retrieve(id);
    const interval = String(p.recurring?.interval ?? '');
    const price =
      typeof p.unit_amount === 'number' && p.recurring && INTERVALS.has(interval)
        ? { amount: p.unit_amount, currency: p.currency, interval: interval as PriceInfo['interval'], intervalCount: p.recurring.interval_count ?? 1 }
        : null;
    return { id, price, active: p.active, ...(price ? {} : { note: 'This isn’t a recurring price with a fixed amount.' }) };
  } catch (e) {
    const msg = stripeMessage(e);
    return { id, price: null, active: null, note: `Stripe couldn’t find this price${msg ? `: ${msg}` : '.'}` };
  }
}

export const WEBHOOK_PATH = '/api/billing/webhook';

export function webhookCheck(endpoints: Stripe.WebhookEndpoint[]): WebhookCheck | null {
  const ours = endpoints.filter((e) => {
    try {
      return new URL(e.url).pathname.replace(/\/$/, '') === WEBHOOK_PATH;
    } catch {
      return false;
    }
  });
  const best = ours.find((e) => e.status === 'enabled') ?? ours[0];
  if (!best) return null;
  const all = best.enabled_events.includes('*');
  return { url: best.url, enabled: best.status === 'enabled', missingEvents: all ? [] : HANDLED_EVENTS.filter((ev) => !best.enabled_events.includes(ev)) };
}

export interface SetupDeps {
  stripeKey?: string;
  webhookSecretSet: boolean;
  priceId?: string;
  yearlyPriceId?: string;
  familyPriceId?: string;
  familyYearlyPriceId?: string;
  trialEnvDays: number;
  siteUrl?: string;
}

export async function stripeSetup(stripe: AdminStripeApi | null, d: SetupDeps): Promise<StripeSetup> {
  const [monthlyPrice, yearlyPrice, familyPrice, familyYearlyPrice, webhook] = await Promise.all([
    checkPrice(stripe, d.priceId),
    checkPrice(stripe, d.yearlyPriceId),
    checkPrice(stripe, d.familyPriceId),
    checkPrice(stripe, d.familyYearlyPriceId),
    stripe
      ? part('webhooks', async () => webhookCheck((await listAll((after) => stripe.webhookEndpoints.list({ limit: 100, ...(after ? { starting_after: after } : {}) }), 3)).items))
      : Promise.resolve<Metric<WebhookCheck | null>>({ value: null, note: 'Set STRIPE_SECRET_KEY to check this.' }),
  ]);
  return {
    secretKey: { set: Boolean(d.stripeKey), mode: keyMode(d.stripeKey) },
    webhookSecret: d.webhookSecretSet,
    monthlyPrice,
    yearlyPrice,
    familyPrice,
    familyYearlyPrice,
    trialEnvDays: d.trialEnvDays,
    webhookUrl: d.siteUrl ? `${d.siteUrl.replace(/\/$/, '')}${WEBHOOK_PATH}` : null,
    webhook,
  };
}

// ---------- Promotion codes ----------

export interface PromoCodeRow {
  id: string;
  code: string;
  active: boolean;
  percentOff: number | null;
  /** In the currency's smallest unit. */
  amountOff: number | null;
  currency: string | null;
  duration: string;
  /** For a "repeating" discount: how many months. */
  months: number | null;
  redeemed: number;
  maxRedemptions: number | null;
  expiresAt: string | null;
  firstTimeOnly: boolean;
  created: string;
  couponId: string | null;
  /** False: the discount behind the code can't be used any more (Stripe's "valid"). */
  couponValid: boolean | null;
  link: string;
}

export function promoRow(p: Stripe.PromotionCode, mode: StripeMode | null, coupon?: Stripe.Coupon | null): PromoCodeRow {
  const c = coupon ?? (typeof p.promotion?.coupon === 'object' ? p.promotion.coupon : null);
  const couponId = c?.id ?? (typeof p.promotion?.coupon === 'string' ? p.promotion.coupon : null);
  return {
    id: p.id,
    code: p.code,
    active: p.active,
    percentOff: c?.percent_off ?? null,
    amountOff: c?.amount_off ?? null,
    currency: c?.currency ?? null,
    duration: c?.duration ?? 'unknown',
    months: c?.duration_in_months ?? null,
    redeemed: p.times_redeemed,
    maxRedemptions: p.max_redemptions,
    expiresAt: p.expires_at ? iso(p.expires_at) : null,
    firstTimeOnly: Boolean(p.restrictions?.first_time_transaction),
    created: iso(p.created),
    couponId,
    couponValid: c ? c.valid : null,
    link: couponId ? dashboardUrl(mode, 'coupons', couponId) : dashboardUrl(mode, 'coupons'),
  };
}

export async function promoCodes(stripe: AdminStripeApi, mode: StripeMode | null): Promise<PromoCodeRow[]> {
  const page = await stripe.promotionCodes.list({ limit: 100, expand: ['data.promotion.coupon'] });
  return page.data.map((p) => promoRow(p, mode));
}

export type Duration = 'once' | 'repeating' | 'forever';

export interface PromoInput {
  /** Upper case letters, digits and dashes. */
  code: string;
  percentOff: number | null;
  /** In the plan's currency, as people read it (e.g. 5 = $5.00). */
  amountOff: number | null;
  duration: Duration;
  /** For "repeating": 1 to 36 months. */
  months: number | null;
  maxRedemptions: number | null;
  expiresInDays: number | null;
  firstTimeOnly: boolean;
}

export const PROMO_LIMITS = {
  code: { min: 3, max: 40 },
  percentOff: { min: 1, max: 100 },
  amountOff: { min: 0.01, max: 10_000 },
  months: { min: 1, max: 36 },
  maxRedemptions: { min: 1, max: 1_000_000 },
  expiresInDays: { min: 1, max: 3650 },
} as const;

const optionalWhole = (v: unknown, r: { min: number; max: number }): number | null | undefined => {
  if (v === undefined || v === null || v === '') return null;
  return typeof v === 'number' && Number.isInteger(v) && v >= r.min && v <= r.max ? v : undefined;
};
const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

/** Checks what Admin sent for a new promotion code. */
export function parsePromoInput(body: unknown): { ok: true; value: PromoInput } | { ok: false; error: string } {
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const code = typeof o.code === 'string' ? o.code.trim().toUpperCase() : '';
  const L = PROMO_LIMITS;
  if (!new RegExp(`^[A-Z0-9-]{${L.code.min},${L.code.max}}$`).test(code)) {
    return { ok: false, error: `The code needs ${L.code.min} to ${L.code.max} letters, digits or dashes.` };
  }
  const pct = o.percentOff;
  const amt = o.amountOff;
  const hasPct = pct !== undefined && pct !== null && pct !== '';
  const hasAmt = amt !== undefined && amt !== null && amt !== '';
  if (hasPct === hasAmt) return { ok: false, error: 'Give either a percent off or an amount off.' };
  if (hasPct && !(typeof pct === 'number' && pct >= L.percentOff.min && pct <= L.percentOff.max && twoDecimals(pct))) {
    return { ok: false, error: `Percent off: ${L.percentOff.min} to ${L.percentOff.max}.` };
  }
  if (hasAmt && !(typeof amt === 'number' && amt >= L.amountOff.min && amt <= L.amountOff.max && twoDecimals(amt))) {
    return { ok: false, error: `Amount off: more than 0 and at most ${L.amountOff.max}, with up to 2 decimals.` };
  }
  const duration = o.duration;
  if (duration !== 'once' && duration !== 'repeating' && duration !== 'forever') return { ok: false, error: 'Choose how long the discount lasts.' };
  const months = duration === 'repeating' ? optionalWhole(o.months, L.months) : null;
  if (duration === 'repeating' && !months) return { ok: false, error: `Months: a whole number from ${L.months.min} to ${L.months.max}.` };
  const maxRedemptions = optionalWhole(o.maxRedemptions, L.maxRedemptions);
  if (maxRedemptions === undefined) return { ok: false, error: `Uses: a whole number from ${L.maxRedemptions.min} to ${L.maxRedemptions.max}, or leave it empty.` };
  const expiresInDays = optionalWhole(o.expiresInDays, L.expiresInDays);
  if (expiresInDays === undefined) return { ok: false, error: `Expires: a whole number of days from ${L.expiresInDays.min} to ${L.expiresInDays.max}, or leave it empty.` };
  return {
    ok: true,
    value: {
      code,
      percentOff: hasPct ? (pct as number) : null,
      amountOff: hasAmt ? (amt as number) : null,
      duration,
      months: months ?? null,
      maxRedemptions,
      expiresInDays,
      firstTimeOnly: o.firstTimeOnly === true,
    },
  };
}

const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);

/** An amount as people read it → Stripe's smallest unit; null if it can't be paid in that currency. */
export function toMinor(amount: number, currency: string): number | null {
  if (ZERO_DECIMAL.has(currency.toLowerCase())) return Number.isInteger(amount) ? amount : null;
  return Math.round(amount * 100);
}

/** In words, for the activity log: "20% off for 3 months", "5.00 usd off once". */
export function offerText(p: Pick<PromoCodeRow, 'percentOff' | 'amountOff' | 'currency' | 'duration' | 'months'>): string {
  const off =
    p.percentOff !== null
      ? `${p.percentOff}% off`
      : `${p.amountOff !== null && p.currency ? (ZERO_DECIMAL.has(p.currency) ? p.amountOff : (p.amountOff / 100).toFixed(2)) : '?'} ${p.currency ?? ''} off`;
  const how = p.duration === 'once' ? 'the first payment' : p.duration === 'forever' ? 'every payment' : `${p.months} month${p.months === 1 ? '' : 's'}`;
  return `${off} ${p.duration === 'repeating' ? 'for' : 'on'} ${how}`;
}

// ---------- The activity log ----------

export type ActivityWriter = (entry: { actorId: string; action: string; target?: string | null; detail: Record<string, unknown> }) => Promise<void>;

/** Adds a row to admin_activity with the secret key. Never throws: the Stripe change already happened. */
export function supabaseActivityWriter(url: string, key: string, fetcher: typeof fetch = fetch): ActivityWriter {
  const base = url.replace(/\/$/, '');
  return async ({ actorId, action, target, detail }) => {
    try {
      const res = await fetcher(`${base}/rest/v1/admin_activity`, {
        method: 'POST',
        headers: { ...supabaseHeaders(key), 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify({ actor_id: actorId, action, target_user: target ?? null, detail }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) console.error(`admin billing: activity log ${res.status}: ${(await res.text()).slice(0, 200)}`);
    } catch (e) {
      console.error('admin billing: activity log failed', e);
    }
  };
}

// ---------- Changing promotion codes ----------

export interface Reply {
  status: number;
  body: Record<string, unknown>;
}

const stripeReply = (e: unknown): Reply | null => {
  const msg = stripeMessage(e);
  const status = (e as { statusCode?: unknown })?.statusCode;
  return msg && typeof status === 'number' && status >= 400 && status < 500 ? { status: 400, body: { error: `Stripe said: ${msg}` } } : null;
};

export async function createPromo(
  stripe: AdminStripeApi,
  input: PromoInput,
  ctx: { priceId?: string; mode: StripeMode | null; actorId: string; log: ActivityWriter; now?: Date },
): Promise<Reply> {
  let currency: string | null = null;
  let amountOff: number | null = null;
  if (input.amountOff !== null) {
    const check = await checkPrice(stripe, ctx.priceId);
    if (!check.price) return { status: 400, body: { error: 'Couldn’t read the plan’s currency from STRIPE_PRICE_ID, so an amount off can’t be set. Use a percent.' } };
    currency = check.price.currency.toLowerCase();
    amountOff = toMinor(input.amountOff, currency);
    if (amountOff === null || amountOff < 1) return { status: 400, body: { error: `${currency.toUpperCase()} has no cents: use a whole amount.` } };
  }
  const nowSec = Math.floor((ctx.now ?? new Date()).getTime() / 1000);
  const metadata = { made_in: 'fridgechef_admin' };
  try {
    const coupon = await stripe.coupons.create({
      name: input.code.slice(0, 40),
      duration: input.duration,
      ...(input.duration === 'repeating' ? { duration_in_months: input.months ?? 1 } : {}),
      ...(input.percentOff !== null ? { percent_off: input.percentOff } : { amount_off: amountOff!, currency: currency! }),
      metadata,
    });
    let promo: Stripe.PromotionCode;
    try {
      promo = await stripe.promotionCodes.create({
        promotion: { type: 'coupon', coupon: coupon.id },
        code: input.code,
        ...(input.maxRedemptions ? { max_redemptions: input.maxRedemptions } : {}),
        ...(input.expiresInDays ? { expires_at: nowSec + input.expiresInDays * DAY } : {}),
        ...(input.firstTimeOnly ? { restrictions: { first_time_transaction: true } } : {}),
        metadata,
      });
    } catch (e) {
      // Don't leave an unused discount behind (e.g. the code was taken).
      await stripe.coupons.del(coupon.id).catch(() => undefined);
      throw e;
    }
    const row = promoRow(promo, ctx.mode, coupon);
    await ctx.log({
      actorId: ctx.actorId,
      action: 'promo_create',
      detail: { code: row.code, id: row.id, offer: offerText(row), max_uses: row.maxRedemptions, expires_at: row.expiresAt, first_time_only: row.firstTimeOnly },
    });
    return { status: 200, body: { promo: row } };
  } catch (e) {
    const r = stripeReply(e);
    if (r) return r;
    throw e;
  }
}

export async function setPromoActive(
  stripe: AdminStripeApi,
  id: unknown,
  active: unknown,
  ctx: { mode: StripeMode | null; actorId: string; log: ActivityWriter },
): Promise<Reply> {
  if (typeof id !== 'string' || !/^promo_[A-Za-z0-9]{1,100}$/.test(id) || typeof active !== 'boolean') {
    return { status: 400, body: { error: 'Which code, and on or off?' } };
  }
  try {
    const promo = await stripe.promotionCodes.update(id, { active, expand: ['promotion.coupon'] });
    const row = promoRow(promo, ctx.mode);
    await ctx.log({ actorId: ctx.actorId, action: active ? 'promo_on' : 'promo_off', detail: { code: row.code, id: row.id } });
    return { status: 200, body: { promo: row } };
  } catch (e) {
    const r = stripeReply(e);
    if (r) return r;
    throw e;
  }
}

// ---------- One person's payments ----------

export interface PaymentRow {
  id: string;
  at: string;
  amount: number;
  currency: string;
  /** succeeded, pending or failed. */
  status: string;
  /** Refunded so far, in the smallest unit. */
  refunded: number;
  /** Why it failed, in Stripe's words (e.g. "Your card has insufficient funds."). */
  failure: string | null;
  /** The customer's receipt page (shareable with them). */
  receiptUrl: string | null;
  link: string;
}

export interface UserPayments {
  mode: StripeMode | null;
  customerId: string | null;
  customerLink: string | null;
  payments: PaymentRow[];
}

export async function userPayments(stripe: AdminStripeApi, reader: Reader, userId: string, mode: StripeMode | null): Promise<UserPayments> {
  let customerId: string | null = null;
  try {
    const rows = await reader.rows<{ stripe_customer_id: string }>('billing_customers', `select=stripe_customer_id&user_id=eq.${userId}&limit=1`);
    customerId = rows[0]?.stripe_customer_id ?? null;
  } catch (e) {
    console.warn('admin billing: billing_customers read failed', e instanceof Error ? e.message : e);
  }
  if (!customerId || !STRIPE_ID.test(customerId)) return { mode, customerId: null, customerLink: null, payments: [] };
  const page = await stripe.charges.list({ customer: customerId, limit: 20 });
  return {
    mode,
    customerId,
    customerLink: dashboardUrl(mode, 'customers', customerId),
    payments: page.data.map((c) => ({
      id: c.id,
      at: iso(c.created),
      amount: c.amount,
      currency: c.currency,
      status: c.status,
      refunded: c.amount_refunded,
      failure: c.failure_message,
      receiptUrl: c.receipt_url,
      link: dashboardUrl(mode, 'payments', idOf(c.payment_intent as string | { id: string } | null) ?? c.id),
    })),
  };
}

// ---------- The requests ----------

export type BillingAction = 'revenue' | 'billing' | 'payments' | 'promo';

export interface AdminBillingDeps extends SetupDeps {
  supabaseUrl?: string;
  anonKey?: string;
  secretKey?: string;
  /** Null when STRIPE_SECRET_KEY isn't set. */
  stripe: AdminStripeApi | null;
  fetcher?: typeof fetch;
  now?: () => Date;
  cache?: CacheStore;
  log?: ActivityWriter;
}

/** Shared by every request this function instance serves. */
export const revenueCache = memoryCache(4);
const REVENUE_KEY = 'admin-revenue-v2';

const NO_STRIPE: Reply = { status: 503, body: { error: 'Stripe isn’t connected: set STRIPE_SECRET_KEY on Netlify (see README → Payments).' } };

export async function handleAdminBilling(req: Request, action: BillingAction, deps: AdminBillingDeps): Promise<Reply> {
  const fetcher = deps.fetcher ?? fetch;
  const user = await signedInUser(req, deps.supabaseUrl, deps.anonKey, fetcher);
  if (!user) return { status: 401, body: { error: 'Sign in with your admin account first.' } };
  if (!deps.supabaseUrl || !deps.secretKey) return { status: 503, body: { error: 'Admin needs SUPABASE_SECRET_KEY on the server.' } };
  const reader = supabaseReader(deps.supabaseUrl, deps.secretKey, fetcher);
  // Checked on every request (never cached), so removing someone from app_admins takes effect at once.
  if (!(await isAdmin(reader, user.id))) return { status: 403, body: { error: 'Only the app’s admin can see this.' } };

  const mode = keyMode(deps.stripeKey);
  const now = deps.now?.() ?? new Date();
  const cache = deps.cache ?? revenueCache;
  const url = new URL(req.url);

  if (action === 'billing') {
    const setup = await stripeSetup(deps.stripe, deps);
    const promos: Metric<PromoCodeRow[]> = deps.stripe
      ? await part('promotion codes', () => promoCodes(deps.stripe!, mode))
      : { value: null, note: 'Set STRIPE_SECRET_KEY to see promotion codes.' };
    return { status: 200, body: { mode, setup, promoCodes: promos } };
  }

  if (!deps.stripe) return NO_STRIPE;
  const stripe = deps.stripe;

  if (action === 'revenue') {
    if (url.searchParams.get('fresh') !== '1') {
      const hit = (await cache.get(REVENUE_KEY)) as Revenue | undefined;
      if (hit) return { status: 200, body: hit as unknown as Record<string, unknown> };
    }
    const revenue = await computeRevenue(stripe, reader, now, mode, familyPriceIds(deps));
    await cache.put(REVENUE_KEY, revenue, REVENUE_CACHE_MS);
    return { status: 200, body: revenue as unknown as Record<string, unknown> };
  }

  if (action === 'payments') {
    const id = url.searchParams.get('user') ?? '';
    if (!UUID.test(id)) return { status: 400, body: { error: 'Which person?' } };
    try {
      return { status: 200, body: (await userPayments(stripe, reader, id.toLowerCase(), mode)) as unknown as Record<string, unknown> };
    } catch (e) {
      const msg = stripeMessage(e);
      console.error('admin billing: payments', e);
      return { status: 502, body: { error: `Couldn’t read payments from Stripe${msg ? `: ${msg}` : '.'}` } };
    }
  }

  // promo
  const body: unknown = await req.json().catch(() => null);
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const log = deps.log ?? supabaseActivityWriter(deps.supabaseUrl, deps.secretKey, fetcher);
  const ctx = { mode, actorId: user.id, log, priceId: deps.priceId, now };
  let reply: Reply;
  if (o.op === 'create') {
    const input = parsePromoInput(o);
    if (!input.ok) return { status: 400, body: { error: input.error } };
    reply = await createPromo(stripe, input.value, ctx);
  } else if (o.op === 'active') {
    reply = await setPromoActive(stripe, o.id, o.active, ctx);
  } else {
    return { status: 400, body: { error: 'Unknown change.' } };
  }
  return reply;
}
