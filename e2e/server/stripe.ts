// A fake Stripe: the parts server/billing.ts uses (its StripeApi interface), plus
// the checkout and customer-portal pages people are sent to. Paying or cancelling
// on those pages sends a webhook event through the real billing code, so plans
// change the way they would in production.

import type { AdminStripeApi } from '../../server/adminBilling';
import type { DeleteStripeApi } from '../../server/adminAccounts';
import type { StripeApi } from '../../server/billing';

export const PRICES: Record<string, { unit_amount: number; interval: 'month' | 'year' }> = {
  price_e2e_monthly: { unit_amount: 399, interval: 'month' },
  price_e2e_yearly: { unit_amount: 3999, interval: 'year' },
  price_e2e_family: { unit_amount: 699, interval: 'month' },
  price_e2e_family_yearly: { unit_amount: 6999, interval: 'year' },
};

interface Session {
  id: string;
  ns: string;
  customer: string;
  userId: string;
  price: string;
  trialDays: number;
  successUrl: string;
  cancelUrl: string;
}

interface Sub {
  id: string;
  object: 'subscription';
  status: string;
  customer: string;
  metadata: Record<string, string>;
  cancel_at_period_end: boolean;
  items: { data: { price: { id: string }; current_period_end: number }[] };
}

let n = 0;
// Shaped like Stripe's (letters and digits after the prefix): the server checks ids it gets back.
const id = (prefix: string) => `${prefix}_E2E${Date.now().toString(36)}${++n}`;
export const sessions = new Map<string, Session>();
export const portals = new Map<string, { ns: string; customer: string; returnUrl: string }>();
export const subscriptions = new Map<string, Sub>();
/** Set per namespace to make Stripe calls fail. */
export const stripeDown = new Set<string>();

export function fakeStripe(ns: string, base: string): StripeApi {
  const down = () => {
    if (stripeDown.has(ns)) throw new Error('fake Stripe is down');
  };
  return {
    customers: {
      async create() {
        down();
        return { id: id('cus') };
      },
    },
    checkout: {
      sessions: {
        async create(p) {
          down();
          const s: Session = {
            id: id('cs'),
            ns,
            customer: String(p.customer),
            userId: String(p.client_reference_id),
            price: String(p.line_items?.[0]?.price),
            trialDays: Number(p.subscription_data?.trial_period_days ?? 0),
            successUrl: String(p.success_url),
            cancelUrl: String(p.cancel_url),
          };
          sessions.set(s.id, s);
          return { url: `${base}/__e2e/stripe/checkout/${s.id}` };
        },
      },
    },
    billingPortal: {
      sessions: {
        async create(p) {
          down();
          const pid = id('bps');
          portals.set(pid, { ns, customer: String(p.customer), returnUrl: String(p.return_url) });
          return { url: `${base}/__e2e/stripe/portal/${pid}` };
        },
      },
    },
    subscriptions: {
      async retrieve(sid: string) {
        down();
        const s = subscriptions.get(sid);
        if (!s) throw new Error(`No such subscription: ${sid}`);
        return structuredClone(s) as never;
      },
    },
    prices: {
      async retrieve(pid: string) {
        down();
        const p = PRICES[pid];
        if (!p) throw new Error(`No such price: ${pid}`);
        return { id: pid, unit_amount: p.unit_amount, currency: 'usd', recurring: { interval: p.interval, interval_count: 1 } } as never;
      },
    },
    webhooks: {
      constructEvent(payload: string, header: string) {
        if (header !== 'e2e-signature') throw new Error('bad signature');
        return JSON.parse(payload) as never;
      },
    },
  };
}

/** Checkout completed: make the subscription and the event Stripe would send. */
export function completeCheckout(sid: string): { event: unknown; session: Session } | undefined {
  const s = sessions.get(sid);
  if (!s) return undefined;
  const now = Math.floor(Date.now() / 1000);
  const end = now + (s.trialDays > 0 ? s.trialDays : PRICES[s.price]?.interval === 'year' ? 365 : 30) * 86_400;
  const sub: Sub = {
    id: id('sub'),
    object: 'subscription',
    status: s.trialDays > 0 ? 'trialing' : 'active',
    customer: s.customer,
    metadata: { supabase_user_id: s.userId },
    cancel_at_period_end: false,
    items: { data: [{ price: { id: s.price }, current_period_end: end }] },
  };
  subscriptions.set(sub.id, sub);
  sessionsNs.set(sub.id, s.ns);
  sessions.delete(sid);
  return {
    session: s,
    event: {
      id: id('evt'),
      type: 'checkout.session.completed',
      created: now,
      data: { object: { id: sid, mode: 'subscription', subscription: sub.id, customer: s.customer, client_reference_id: s.userId } },
    },
  };
}

/** A customer who already pays (for tests that start there): their subscription. */
export function addSubscription(ns: string, userId: string, status = 'active'): Sub {
  const end = Math.floor(Date.now() / 1000) + 30 * 86_400;
  const sub: Sub = {
    id: id('sub'),
    object: 'subscription',
    status,
    customer: id('cus'),
    metadata: { supabase_user_id: userId },
    cancel_at_period_end: false,
    items: { data: [{ price: { id: 'price_e2e_monthly' }, current_period_end: end }] },
  };
  subscriptions.set(sub.id, sub);
  sessionsNs.set(sub.id, ns);
  return sub;
}

/** Cancel now from the portal. */
export function cancelFromPortal(pid: string): { event: unknown; returnUrl: string } | undefined {
  const p = portals.get(pid);
  if (!p) return undefined;
  const sub = [...subscriptions.values()].find((x) => x.customer === p.customer && x.status !== 'canceled');
  if (!sub) return { event: null, returnUrl: p.returnUrl };
  sub.status = 'canceled';
  return {
    returnUrl: p.returnUrl,
    event: { id: id('evt'), type: 'customer.subscription.deleted', created: Math.floor(Date.now() / 1000), data: { object: sub } },
  };
}

export const checkoutPage = (sid: string) => {
  const s = sessions.get(sid);
  if (!s) return '<!doctype html><title>Fake Stripe</title><h1>This checkout link expired.</h1>';
  return `<!doctype html><title>Fake Stripe Checkout</title><h1>Fake Stripe Checkout</h1>
<p id="price">${s.price}</p><p id="trial">${s.trialDays} day trial</p>
<a href="/__e2e/stripe/pay/${sid}">Pay</a> <a href="${s.cancelUrl}">Back</a>`;
};

export const portalPage = (pid: string) => {
  const p = portals.get(pid);
  if (!p) return '<!doctype html><title>Fake Stripe</title><h1>This portal link expired.</h1>';
  return `<!doctype html><title>Fake Stripe Portal</title><h1>Fake Stripe customer portal</h1>
<a href="/__e2e/stripe/cancel/${pid}">Cancel subscription</a> <a href="${p.returnUrl}">Return to Already Dinner</a>`;
};

// ---------- What Admin → Billing and Revenue read (server/adminBilling.ts AdminStripeApi) ----------


interface Coupon {
  id: string;
  object: 'coupon';
  name: string | null;
  duration: string;
  duration_in_months: number | null;
  percent_off: number | null;
  amount_off: number | null;
  currency: string | null;
  valid: boolean;
  created: number;
  metadata: Record<string, string>;
}
interface Promo {
  id: string;
  object: 'promotion_code';
  code: string;
  active: boolean;
  times_redeemed: number;
  max_redemptions: number | null;
  expires_at: number | null;
  restrictions: { first_time_transaction: boolean };
  created: number;
  promotion: { type: 'coupon'; coupon: string };
  metadata: Record<string, string>;
}

/** Per namespace: promotion codes and coupons made in Admin, and charges per customer. */
const coupons = new Map<string, Map<string, Coupon>>();
const promos = new Map<string, Map<string, Promo>>();
export const charges = new Map<string, { customer: string; amount: number; status: string; failure?: string }[]>();
/** Calls Admin made, for tests. */
export const adminCalls = new Map<string, string[]>();

const of = <T>(m: Map<string, Map<string, T>>, ns: string) => {
  let x = m.get(ns);
  if (!x) m.set(ns, (x = new Map()));
  return x;
};
const page = <T>(data: T[]) => ({ object: 'list' as const, data, has_more: false, url: '/v1/e2e' });
const stripeError = (message: string) => Object.assign(new Error(message), { type: 'StripeInvalidRequestError', statusCode: 400, raw: { message } });

export function fakeAdminStripe(ns: string): AdminStripeApi {
  const calls = adminCalls.get(ns) ?? [];
  adminCalls.set(ns, calls);
  const down = (what: string) => {
    calls.push(what);
    if (stripeDown.has(ns)) throw Object.assign(new Error('fake Stripe is down'), { type: 'StripeConnectionError' });
  };
  const subsOf = () => [...subscriptions.values()].filter((s) => sessionsNs.get(s.id) === ns);
  const expandPromo = (p: Promo) => ({ ...p, promotion: { type: 'coupon', coupon: of(coupons, ns).get(p.promotion.coupon) ?? p.promotion.coupon } });
  return {
    subscriptions: {
      async list() {
        down('subscriptions.list');
        return page(
          subsOf().map((s) => ({
            ...s,
            created: Math.floor(Date.now() / 1000) - 86_400,
            currency: 'usd',
            cancel_at: null,
            discounts: [],
            items: { data: s.items.data.map((i) => ({ ...i, quantity: 1, price: { id: i.price.id, unit_amount: PRICES[i.price.id]?.unit_amount ?? 0, currency: 'usd', recurring: { interval: PRICES[i.price.id]?.interval ?? 'month', interval_count: 1 } } })) },
          })),
        ) as never;
      },
    },
    invoices: {
      async list() {
        down('invoices.list');
        return page([]) as never;
      },
    },
    refunds: {
      async list() {
        down('refunds.list');
        return page([]) as never;
      },
    },
    charges: {
      async list(p) {
        down('charges.list');
        const rows = (charges.get(ns) ?? []).filter((c) => c.customer === p.customer);
        return page(
          rows.map((c, i) => ({
            id: `ch_e2e_${i + 1}`,
            created: Math.floor(Date.now() / 1000) - i * 86_400,
            amount: c.amount,
            currency: 'usd',
            status: c.status,
            amount_refunded: 0,
            failure_message: c.failure ?? null,
            receipt_url: null,
            payment_intent: `pi_e2e_${i + 1}`,
          })),
        ) as never;
      },
    },
    coupons: {
      async list() {
        down('coupons.list');
        return page([...of(coupons, ns).values()]) as never;
      },
      async create(p) {
        down('coupons.create');
        const c: Coupon = {
          id: id('co'),
          object: 'coupon',
          name: p.name ?? null,
          duration: String(p.duration),
          duration_in_months: p.duration_in_months ?? null,
          percent_off: p.percent_off ?? null,
          amount_off: p.amount_off ?? null,
          currency: p.currency ?? null,
          valid: true,
          created: Math.floor(Date.now() / 1000),
          metadata: (p.metadata as Record<string, string>) ?? {},
        };
        of(coupons, ns).set(c.id, c);
        return c as never;
      },
      async del(cid: string) {
        down('coupons.del');
        of(coupons, ns).delete(cid);
        return { id: cid, deleted: true };
      },
    },
    promotionCodes: {
      async list() {
        down('promotionCodes.list');
        return page([...of(promos, ns).values()].map(expandPromo)) as never;
      },
      async create(p) {
        down('promotionCodes.create');
        const code = String(p.code);
        if ([...of(promos, ns).values()].some((x) => x.code.toUpperCase() === code.toUpperCase())) {
          throw stripeError('A promotion code with this code already exists.');
        }
        const promo: Promo = {
          id: `promo_e2e${Date.now().toString(36)}${++n}`,
          object: 'promotion_code',
          code,
          active: true,
          times_redeemed: 0,
          max_redemptions: p.max_redemptions ?? null,
          expires_at: p.expires_at ?? null,
          restrictions: { first_time_transaction: Boolean(p.restrictions?.first_time_transaction) },
          created: Math.floor(Date.now() / 1000),
          promotion: { type: 'coupon', coupon: String((p as { promotion?: { coupon?: string } }).promotion?.coupon) },
          metadata: (p.metadata as Record<string, string>) ?? {},
        };
        of(promos, ns).set(promo.id, promo);
        return promo as never;
      },
      async update(pid: string, p) {
        down('promotionCodes.update');
        const promo = of(promos, ns).get(pid);
        if (!promo) throw stripeError(`No such promotion code: '${pid}'`);
        if (typeof p.active === 'boolean') promo.active = p.active;
        return expandPromo(promo) as never;
      },
    },
    webhookEndpoints: {
      async list() {
        down('webhookEndpoints.list');
        return page([
          { id: 'we_e2e', object: 'webhook_endpoint', url: 'http://localhost:8100/api/billing/webhook', status: 'enabled', enabled_events: ['*'] },
        ]) as never;
      },
    },
    prices: {
      async retrieve(pid: string) {
        down('prices.retrieve');
        const p = PRICES[pid];
        if (!p) throw stripeError(`No such price: '${pid}'`);
        return { id: pid, unit_amount: p.unit_amount, currency: 'usd', recurring: { interval: p.interval, interval_count: 1 }, active: true } as never;
      },
    },
  };
}

/** Which namespace made each subscription (so Admin → Revenue only sees its own). */
export const sessionsNs = new Map<string, string>();

// ---------- What Admin → Delete account uses (server/adminAccounts.ts DeleteStripeApi) ----------

/** Customers Admin deleted, per namespace. */
export const deletedCustomers = new Map<string, Set<string>>();

export function fakeDeleteStripe(ns: string): DeleteStripeApi {
  const calls = adminCalls.get(ns) ?? [];
  adminCalls.set(ns, calls);
  const down = (what: string) => {
    calls.push(what);
    if (stripeDown.has(ns)) throw Object.assign(new Error('fake Stripe is down'), { type: 'StripeConnectionError' });
  };
  return {
    subscriptions: {
      async list(params) {
        down('subscriptions.list');
        return page([...subscriptions.values()].filter((s) => sessionsNs.get(s.id) === ns && s.customer === params.customer)) as never;
      },
      async cancel(subId) {
        down('subscriptions.cancel');
        const sub = subscriptions.get(subId);
        if (!sub || sessionsNs.get(subId) !== ns) throw stripeError(`No such subscription: '${subId}'`);
        sub.status = 'canceled';
        return sub as never;
      },
    },
    customers: {
      async del(customer) {
        down('customers.del');
        let gone = deletedCustomers.get(ns);
        if (!gone) deletedCustomers.set(ns, (gone = new Set()));
        gone.add(customer);
        return { id: customer, object: 'customer', deleted: true };
      },
    },
  };
}
