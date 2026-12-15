// Admin → Revenue and Admin → Billing (server/adminBilling.ts), and the billing
// settings the Plan screen and checkout follow (server/billing.ts). Stripe and
// Supabase are faked: no network.

import type Stripe from 'stripe';
import {
  type AdminBillingDeps,
  type AdminStripeApi,
  afterDiscounts,
  billOf,
  cancellingSoon,
  collected,
  createPromo,
  dashboardUrl,
  failedPayments,
  handleAdminBilling,
  keyMode,
  listAll,
  monthStart,
  offerText,
  type Page,
  parsePromoInput,
  type Revenue,
  revenueNumbers,
  setPromoActive,
  toMinor,
  trialOutcome,
  webhookCheck,
} from '../server/adminBilling';
import {
  type BillingDeps,
  billingOptions,
  clearPriceCache,
  createCheckout,
  graceSecondsFor,
  offeredPeriods,
  PAYMENT_GRACE_SECONDS,
  planFromSubscription,
  type StripeApi,
} from '../server/billing';
import { DEFAULT_BILLING_SETTINGS, parseBillingSettings } from '../server/settings';
import { memoryCache } from '../server/limits';
import * as app from '../src/domain/adminSettings';
import { chosenPeriod, type BillingOptions } from '../src/domain/plan';
import * as words from '../src/domain/adminBilling';
import { describeActivity } from '../src/domain/adminUsers';

const DAY = 86_400;
const NOW = new Date('2026-12-15T12:00:00Z');
const NOW_S = Math.floor(NOW.getTime() / 1000);
const ago = (days: number) => NOW_S - days * DAY;

const price = (amount: number, interval: 'month' | 'year', currency = 'usd') =>
  ({ id: `price_${interval}`, unit_amount: amount, currency, recurring: { interval, interval_count: 1 } }) as Stripe.Price;

function sub(id: string, over: Partial<Stripe.Subscription> & { price?: Stripe.Price } = {}): Stripe.Subscription {
  const { price: p = price(500, 'month'), ...rest } = over;
  return {
    id,
    object: 'subscription',
    customer: `cus_${id}`,
    currency: p.currency,
    status: 'active',
    created: ago(200),
    start_date: ago(200),
    trial_start: null,
    trial_end: null,
    ended_at: null,
    cancel_at: null,
    cancel_at_period_end: false,
    cancellation_details: null,
    discounts: [],
    items: { object: 'list', data: [{ price: p, quantity: 1, current_period_end: NOW_S + 10 * DAY } as Stripe.SubscriptionItem], has_more: false, url: '' },
    ...rest,
  } as Stripe.Subscription;
}

const coupon = (id: string, over: Partial<Stripe.Coupon> = {}) =>
  ({ id, percent_off: null, amount_off: null, currency: null, duration: 'forever', duration_in_months: null, valid: true, ...over }) as Stripe.Coupon;
const discount = (c: string | Stripe.Coupon, end: number | null = null) => ({ id: 'di_1', end, source: { type: 'coupon', coupon: c } }) as Stripe.Discount;

// ---------- Small pieces ----------

describe('keys, links and lists', () => {
  test('test or live from the key prefix only', () => {
    expect(keyMode(undefined)).toBeNull();
    expect(keyMode('sk_test_abc')).toBe('test');
    expect(keyMode('rk_live_abc')).toBe('live');
    expect(keyMode('nonsense')).toBe('unknown');
  });

  test('dashboard links go to test mode when the key is a test key', () => {
    expect(dashboardUrl('test', 'invoices', 'in_1')).toBe('https://dashboard.stripe.com/test/invoices/in_1');
    expect(dashboardUrl('live', 'customers', 'cus_1')).toBe('https://dashboard.stripe.com/customers/cus_1');
    expect(dashboardUrl(null, 'webhooks')).toBe('https://dashboard.stripe.com/webhooks');
  });

  test('every page of a list, up to a cap', async () => {
    const pages = [
      { data: [{ id: 'a' }, { id: 'b' }], has_more: true },
      { data: [{ id: 'c' }], has_more: true },
      { data: [{ id: 'd' }], has_more: false },
    ];
    const seen: (string | undefined)[] = [];
    const list = async (after?: string) => {
      seen.push(after);
      return pages[seen.length - 1];
    };
    expect(await listAll(list)).toEqual({ items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], truncated: false });
    expect(seen).toEqual([undefined, 'b', 'c']);
    seen.length = 0;
    expect((await listAll(list, 2)).truncated).toBe(true);
  });
});

// ---------- Revenue ----------

describe('revenue numbers', () => {
  test('a bill per month: yearly is ÷ 12, quantities count', () => {
    expect(billOf(sub('m'))).toEqual({ amount: 500, perMonth: 500, currency: 'usd', period: 'monthly' });
    const y = billOf(sub('y', { price: price(4800, 'year') }))!;
    expect(y.period).toBe('yearly');
    expect(y.perMonth).toBeCloseTo(400);
    const two = sub('q');
    two.items.data[0].quantity = 2;
    expect(billOf(two)?.amount).toBe(1000);
  });

  test('discounts: percent, an amount in the same currency, ended ones ignored', () => {
    const coupons = new Map([['c20', coupon('c20', { percent_off: 20 })]]);
    expect(afterDiscounts(500, 'usd', [discount('c20')], coupons, NOW_S)).toBe(400);
    expect(afterDiscounts(500, 'usd', [discount(coupon('x', { amount_off: 100, currency: 'usd' }))], coupons, NOW_S)).toBe(400);
    expect(afterDiscounts(500, 'usd', [discount(coupon('x', { amount_off: 100, currency: 'eur' }))], coupons, NOW_S)).toBe(500);
    expect(afterDiscounts(500, 'usd', [discount('c20', ago(1))], coupons, NOW_S)).toBe(500);
    expect(afterDiscounts(500, 'usd', [discount(coupon('x', { amount_off: 900, currency: 'usd' }))], coupons, NOW_S)).toBe(0);
  });

  test('trial outcomes', () => {
    const t = (over: Partial<Stripe.Subscription>) => trialOutcome(sub('t', { trial_start: ago(40), trial_end: ago(33), ...over }));
    expect(t({ status: 'active' })).toBe('paid');
    expect(t({ status: 'canceled', ended_at: ago(33) })).toBe('didNotPay');
    expect(t({ status: 'canceled', ended_at: ago(20), cancellation_details: { reason: 'payment_failed' } as Stripe.Subscription.CancellationDetails })).toBe('didNotPay');
    expect(t({ status: 'canceled', ended_at: ago(2) })).toBe('paid');
    expect(t({ status: 'past_due' })).toBe('waiting');
  });

  test('MRR, statuses, plans, the last 30 days, churn and trials', () => {
    const coupons = new Map([['half', coupon('half', { percent_off: 50 })]]);
    const subs = [
      sub('a'), // $5/mo
      sub('b', { price: price(4800, 'year') }), // $400/mo-equivalent… in cents: 4800/12 = 400
      sub('c', { discounts: [discount('half')] }), // $2.50
      sub('d', { status: 'past_due' }), // counts in MRR
      sub('e', { status: 'trialing', created: ago(3), trial_start: ago(3), trial_end: NOW_S + 4 * DAY }), // not in MRR
      sub('f', { status: 'active', cancel_at_period_end: true }),
      sub('g', { status: 'canceled', ended_at: ago(10) }), // paying 30 days ago, left
      sub('h', { status: 'canceled', created: ago(50), trial_start: ago(50), trial_end: ago(43), ended_at: ago(43) }), // trial, never paid
      sub('i', { status: 'active', created: ago(20), trial_start: ago(20), trial_end: ago(13) }), // trial → paid
      sub('j', { status: 'incomplete_expired', created: ago(5) }), // never started: ignored
      sub('k', { status: 'unpaid' }),
      sub('l', { price: price(900, 'month', 'eur') }),
    ];
    const n = revenueNumbers(subs, coupons, NOW);
    expect(n.mrr).toEqual({ usd: 500 + 400 + 250 + 500 + 500 + 500, eur: 900 });
    expect(n).toMatchObject({ paying: 6, trialing: 1, pastDue: 1, unpaid: 1, cancelling: 1 });
    expect(n.plans).toEqual({ monthly: 7, yearly: 1, other: 0 });
    expect(n.last30).toEqual({ started: 2, trialsStarted: 2, ended: 1 });
    // Paying 30 days ago: a, b, c, d, f, g, k, l (not e or i: in a trial; not h: never paid).
    expect(n.churn).toEqual({ payingAtStart: 8, left: 1 });
    expect(n.trials90).toEqual({ ended: 2, paid: 1, didNotPay: 1, waiting: 0 });
  });
});

describe('money collected', () => {
  const inv = (over: Partial<Stripe.Invoice>) =>
    ({ id: 'in', status: 'paid', amount_paid: 500, currency: 'usd', created: ago(1), status_transitions: { paid_at: ago(1) }, ...over }) as Stripe.Invoice;

  test('by month, the last 30 days, and refunds', () => {
    const c = collected(
      [
        inv({}),
        inv({ amount_paid: 4800, status_transitions: { paid_at: ago(40) } as Stripe.Invoice.StatusTransitions }),
        inv({ amount_paid: 0 }), // a trial's $0 invoice
        inv({ status: 'open' }),
        inv({ amount_paid: 300, created: ago(400), status_transitions: { paid_at: ago(400) } as Stripe.Invoice.StatusTransitions }), // too old for a month
      ],
      [
        { id: 're_1', amount: 200, currency: 'usd', created: ago(2), status: 'succeeded' } as Stripe.Refund,
        { id: 're_2', amount: 999, currency: 'usd', created: ago(2), status: 'failed' } as Stripe.Refund,
      ],
      NOW,
    );
    expect(c.byMonth.map((m) => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(c.byMonth[5].amount).toEqual({ usd: 500 });
    expect(c.byMonth[4].amount).toEqual({ usd: 4800 });
    expect(c.last30).toEqual({ usd: 500 });
    expect(c.refunded30).toEqual({ usd: 200 });
    expect(new Date(monthStart(NOW, 5) * 1000).toISOString()).toBe('2026-07-01T00:00:00.000Z');
  });
});

describe('people to look at', () => {
  test('failed payments: open, tried and still owed; matched to accounts', () => {
    const open = [
      { id: 'in_1', status: 'open', attempt_count: 2, amount_remaining: 500, currency: 'usd', created: ago(3), customer: 'cus_a', customer_email: 'a@x.test', customer_name: 'A', next_payment_attempt: NOW_S + DAY, parent: { subscription_details: { subscription: 'sub_a' } } },
      { id: 'in_2', status: 'open', attempt_count: 0, amount_remaining: 500, currency: 'usd', created: ago(1), customer: 'cus_b' },
      { id: 'in_3', status: 'open', attempt_count: 4, amount_remaining: 500, currency: 'usd', created: ago(1), customer: 'cus_c', next_payment_attempt: null },
    ] as unknown as Stripe.Invoice[];
    const rows = failedPayments(open, new Map([['cus_a', 'user-a']]), new Map([['sub_a', 'past_due']]), 'test');
    expect(rows.map((r) => r.invoiceId)).toEqual(['in_3', 'in_1']);
    expect(rows[1]).toMatchObject({ userId: 'user-a', email: 'a@x.test', attempts: 2, subscriptionStatus: 'past_due', link: 'https://dashboard.stripe.com/test/invoices/in_1' });
    expect(rows[0]).toMatchObject({ userId: null, nextTry: null });
  });

  test('set to cancel, soonest first, with the email from Stripe', () => {
    const subs = [
      sub('a', { cancel_at_period_end: true, customer: { id: 'cus_a', email: 'a@x.test' } as Stripe.Customer }),
      sub('b', { cancel_at: NOW_S + 2 * DAY }),
      sub('c'),
    ];
    const rows = cancellingSoon(subs, new Map([['cus_a', 'user-a']]), 'live');
    expect(rows.map((r) => r.subscriptionId)).toEqual(['b', 'a']);
    expect(rows[1]).toMatchObject({ userId: 'user-a', email: 'a@x.test', period: 'monthly' });
  });
});

// ---------- Setup ----------

describe('webhook check', () => {
  const ep = (url: string, status: string, events: string[]) => ({ id: 'we', url, status, enabled_events: events }) as Stripe.WebhookEndpoint;
  test('finds ours and lists missing events', () => {
    expect(webhookCheck([ep('https://other.test/hook', 'enabled', ['*'])])).toBeNull();
    expect(webhookCheck([ep('https://site.test/api/billing/webhook', 'enabled', ['*'])])).toEqual({ url: 'https://site.test/api/billing/webhook', enabled: true, missingEvents: [] });
    expect(webhookCheck([ep('https://site.test/api/billing/webhook/', 'disabled', ['checkout.session.completed'])])?.missingEvents).toEqual([
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'invoice.payment_failed',
    ]);
  });
});

// ---------- Promotion codes ----------

describe('promotion codes', () => {
  test('what Admin may send', () => {
    expect(parsePromoInput({ code: ' save-20 ', percentOff: 20, duration: 'repeating', months: 3 })).toEqual({
      ok: true,
      value: { code: 'SAVE-20', percentOff: 20, amountOff: null, duration: 'repeating', months: 3, maxRedemptions: null, expiresInDays: null, firstTimeOnly: false },
    });
    expect(parsePromoInput({ code: 'X', percentOff: 20, duration: 'once' }).ok).toBe(false);
    expect(parsePromoInput({ code: 'HAS SPACE', percentOff: 20, duration: 'once' }).ok).toBe(false);
    expect(parsePromoInput({ code: 'BOTH', percentOff: 20, amountOff: 5, duration: 'once' }).ok).toBe(false);
    expect(parsePromoInput({ code: 'NONE', duration: 'once' }).ok).toBe(false);
    expect(parsePromoInput({ code: 'PCT', percentOff: 120, duration: 'once' }).ok).toBe(false);
    expect(parsePromoInput({ code: 'AMT', amountOff: 1.005, duration: 'once' }).ok).toBe(false);
    expect(parsePromoInput({ code: 'REP', percentOff: 10, duration: 'repeating' }).ok).toBe(false);
    expect(parsePromoInput({ code: 'USES', percentOff: 10, duration: 'once', maxRedemptions: 0 }).ok).toBe(false);
    expect(parsePromoInput({ code: 'EXP', percentOff: 10, duration: 'forever', expiresInDays: 30, maxRedemptions: 50, firstTimeOnly: true })).toMatchObject({
      ok: true,
      value: { expiresInDays: 30, maxRedemptions: 50, firstTimeOnly: true, months: null },
    });
  });

  test('amounts in the smallest unit, and in words', () => {
    expect(toMinor(4.99, 'usd')).toBe(499);
    expect(toMinor(500, 'JPY')).toBe(500);
    expect(toMinor(1.5, 'jpy')).toBeNull();
    expect(offerText({ percentOff: 20, amountOff: null, currency: null, duration: 'repeating', months: 3 })).toBe('20% off for 3 months');
    expect(offerText({ percentOff: null, amountOff: 500, currency: 'usd', duration: 'once', months: null })).toBe('5.00 usd off on the first payment');
  });
});

// ---------- A fake Stripe for the requests ----------

const page = <T>(data: T[], has_more = false): Page<T> => ({ data, has_more });

function fakeStripe(over: Partial<{ promoFails: boolean }> = {}) {
  const calls = { coupons: [] as Stripe.CouponCreateParams[], deleted: [] as string[], promos: [] as Stripe.PromotionCodeCreateParams[], updates: [] as unknown[], subsLists: 0, charges: [] as unknown[] };
  const stripe: AdminStripeApi = {
    subscriptions: {
      async list() {
        calls.subsLists++;
        return page([sub('a'), sub('b', { status: 'past_due' })]);
      },
    },
    invoices: {
      async list(p) {
        if (p.status === 'open') {
          return page([{ id: 'in_1', status: 'open', attempt_count: 1, amount_remaining: 500, currency: 'usd', created: ago(1), customer: 'cus_b', customer_email: 'b@x.test', next_payment_attempt: NOW_S + DAY } as unknown as Stripe.Invoice]);
        }
        return page([{ id: 'in_0', status: 'paid', amount_paid: 500, currency: 'usd', created: ago(1), status_transitions: { paid_at: ago(1) } } as unknown as Stripe.Invoice]);
      },
    },
    refunds: { list: async () => page([]) },
    charges: {
      async list(p) {
        calls.charges.push(p);
        return page([{ id: 'ch_1', created: ago(1), amount: 500, currency: 'usd', status: 'failed', amount_refunded: 0, failure_message: 'Your card was declined.', receipt_url: null, payment_intent: 'pi_1' } as Stripe.Charge]);
      },
    },
    coupons: {
      list: async () => page([]),
      async create(p) {
        calls.coupons.push(p);
        return coupon('co_new', { percent_off: p.percent_off ?? null, amount_off: p.amount_off ?? null, currency: p.currency ?? null, duration: p.duration as Stripe.Coupon.Duration, duration_in_months: p.duration_in_months ?? null });
      },
      async del(id) {
        calls.deleted.push(id);
        return {};
      },
    },
    promotionCodes: {
      list: async () => page([{ id: 'promo_1', code: 'HELLO', active: true, times_redeemed: 2, max_redemptions: null, expires_at: null, created: ago(5), restrictions: {}, promotion: { type: 'coupon', coupon: coupon('co_1', { percent_off: 10 }) } } as unknown as Stripe.PromotionCode]),
      async create(p) {
        calls.promos.push(p);
        if (over.promoFails) throw Object.assign(new Error('An active promotion code with `code: SAVE20` already exists.'), { type: 'StripeInvalidRequestError', statusCode: 400 });
        return { id: 'promo_new', code: p.code, active: true, times_redeemed: 0, max_redemptions: p.max_redemptions ?? null, expires_at: p.expires_at ?? null, created: NOW_S, restrictions: p.restrictions ?? {}, promotion: { type: 'coupon', coupon: 'co_new' } } as unknown as Stripe.PromotionCode;
      },
      async update(id, p) {
        calls.updates.push({ id, ...p });
        return { id, code: 'HELLO', active: p.active, times_redeemed: 2, max_redemptions: null, expires_at: null, created: ago(5), restrictions: {}, promotion: { type: 'coupon', coupon: coupon('co_1') } } as unknown as Stripe.PromotionCode;
      },
    },
    webhookEndpoints: { list: async () => page([{ id: 'we_1', url: 'https://site.test/api/billing/webhook', status: 'enabled', enabled_events: ['*'] } as Stripe.WebhookEndpoint]) },
    prices: { retrieve: async (id) => ({ id, unit_amount: 499, currency: 'usd', recurring: { interval: 'month', interval_count: 1 } as Stripe.Price.Recurring, active: true }) },
  };
  return { stripe, calls };
}

const ADMIN = '11111111-1111-4111-8111-111111111111';
const PLAIN = '22222222-2222-4222-8222-222222222222';
const SB = 'https://sb.test';

function fakeSupabase() {
  const activity: Record<string, unknown>[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    if (url.pathname === '/auth/v1/user') {
      const token = headers.get('authorization')?.replace('Bearer ', '');
      const id = token === 'admin-token' ? ADMIN : token === 'plain-token' ? PLAIN : null;
      return id ? Response.json({ id, email: 'someone@x.test' }) : new Response('{}', { status: 401 });
    }
    if (headers.get('apikey') !== 'sb_secret_test') return new Response('{}', { status: 401 });
    const table = url.pathname.replace('/rest/v1/', '');
    if (table === 'app_admins') return Response.json(url.searchParams.get('user_id') === `eq.${ADMIN}` ? [{ user_id: ADMIN }] : []);
    if (table === 'billing_customers') {
      const rows = [{ user_id: PLAIN, stripe_customer_id: 'cus_b' }];
      const byUser = url.searchParams.get('user_id');
      return Response.json(byUser ? rows.filter((r) => `eq.${r.user_id}` === byUser) : rows);
    }
    if (table === 'admin_activity' && init?.method === 'POST') {
      activity.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 201 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { fetcher, activity };
}

const SECRET_KEY = 'sk_test_verysecret123';

function deps(fetcher: typeof fetch, stripe: AdminStripeApi | null, over: Partial<AdminBillingDeps> = {}): AdminBillingDeps {
  return {
    supabaseUrl: SB,
    anonKey: 'anon',
    secretKey: 'sb_secret_test',
    fetcher,
    stripe,
    stripeKey: stripe ? SECRET_KEY : undefined,
    webhookSecretSet: true,
    priceId: 'price_month',
    trialEnvDays: 7,
    siteUrl: 'https://site.test',
    now: () => NOW,
    cache: memoryCache(),
    ...over,
  };
}

const get = (path: string, token?: string) => new Request(`https://site.test/api/admin/${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
const post = (body: object, token = 'admin-token') =>
  new Request('https://site.test/api/admin/promo', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('the admin billing requests', () => {
  test('only the admin, checked on the server', async () => {
    const { fetcher } = fakeSupabase();
    const { stripe } = fakeStripe();
    expect((await handleAdminBilling(get('revenue'), 'revenue', deps(fetcher, stripe))).status).toBe(401);
    expect((await handleAdminBilling(get('revenue', 'plain-token'), 'revenue', deps(fetcher, stripe))).status).toBe(403);
    expect((await handleAdminBilling(post({ op: 'active', id: 'promo_1', active: false }, 'plain-token'), 'promo', deps(fetcher, stripe))).status).toBe(403);
    expect((await handleAdminBilling(get('revenue', 'admin-token'), 'revenue', deps(fetcher, stripe, { secretKey: undefined }))).status).toBe(503);
  });

  test('revenue: numbers from Stripe, kept for 2 minutes unless fresh is asked for', async () => {
    const { fetcher } = fakeSupabase();
    const { stripe, calls } = fakeStripe();
    const d = deps(fetcher, stripe);
    const r = await handleAdminBilling(get('revenue', 'admin-token'), 'revenue', d);
    expect(r.status).toBe(200);
    const rev = r.body as unknown as Revenue;
    expect(rev.mode).toBe('test');
    expect(rev.numbers.value?.mrr).toEqual({ usd: 1000 });
    expect(rev.collected.value?.last30).toEqual({ usd: 500 });
    expect(rev.failed.value?.[0]).toMatchObject({ invoiceId: 'in_1', userId: PLAIN, email: 'b@x.test' });
    await handleAdminBilling(get('revenue', 'admin-token'), 'revenue', d);
    expect(calls.subsLists).toBe(1);
    await handleAdminBilling(get('revenue?fresh=1', 'admin-token'), 'revenue', d);
    expect(calls.subsLists).toBe(2);
  });

  test('revenue without Stripe says how to connect it', async () => {
    const { fetcher } = fakeSupabase();
    const r = await handleAdminBilling(get('revenue', 'admin-token'), 'revenue', deps(fetcher, null));
    expect(r.status).toBe(503);
    expect(String(r.body.error)).toMatch(/STRIPE_SECRET_KEY/);
  });

  test('billing: the setup says what is set, never a key', async () => {
    const { fetcher } = fakeSupabase();
    const { stripe } = fakeStripe();
    const r = await handleAdminBilling(get('billing', 'admin-token'), 'billing', deps(fetcher, stripe));
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain(SECRET_KEY);
    expect(JSON.stringify(r.body)).not.toContain('verysecret');
    expect(r.body.setup).toMatchObject({
      secretKey: { set: true, mode: 'test' },
      webhookSecret: true,
      monthlyPrice: { id: 'price_month', active: true, price: { amount: 499, currency: 'usd', interval: 'month', intervalCount: 1 } },
      yearlyPrice: { id: null },
      trialEnvDays: 7,
      webhookUrl: 'https://site.test/api/billing/webhook',
      webhook: { value: { enabled: true, missingEvents: [] } },
    });
    expect((r.body.promoCodes as { value: { code: string; percentOff: number; redeemed: number }[] }).value[0]).toMatchObject({ code: 'HELLO', percentOff: 10, redeemed: 2 });

    const none = await handleAdminBilling(get('billing', 'admin-token'), 'billing', deps(fetcher, null));
    expect(none.status).toBe(200);
    expect(none.body.setup).toMatchObject({ secretKey: { set: false, mode: null } });
  });

  test('payments: one person, by their account id', async () => {
    const { fetcher } = fakeSupabase();
    const { stripe, calls } = fakeStripe();
    expect((await handleAdminBilling(get('payments?user=nope', 'admin-token'), 'payments', deps(fetcher, stripe))).status).toBe(400);
    const r = await handleAdminBilling(get(`payments?user=${PLAIN}`, 'admin-token'), 'payments', deps(fetcher, stripe));
    expect(r.status).toBe(200);
    expect(calls.charges).toEqual([{ customer: 'cus_b', limit: 20 }]);
    expect(r.body).toMatchObject({ customerId: 'cus_b', customerLink: 'https://dashboard.stripe.com/test/customers/cus_b' });
    expect((r.body.payments as { failure: string; link: string }[])[0]).toMatchObject({ failure: 'Your card was declined.', link: 'https://dashboard.stripe.com/test/payments/pi_1' });
    const nobody = await handleAdminBilling(get(`payments?user=${ADMIN}`, 'admin-token'), 'payments', deps(fetcher, stripe));
    expect(nobody.body).toMatchObject({ customerId: null, payments: [] });
  });

  test('promo: make a code (logged), and turn one off', async () => {
    const { fetcher, activity } = fakeSupabase();
    const { stripe, calls } = fakeStripe();
    const bad = await handleAdminBilling(post({ op: 'create', code: 'x' }), 'promo', deps(fetcher, stripe));
    expect(bad.status).toBe(400);

    const r = await handleAdminBilling(post({ op: 'create', code: 'save5', amountOff: 5, duration: 'once', maxRedemptions: 100, expiresInDays: 30, firstTimeOnly: true }), 'promo', deps(fetcher, stripe));
    expect(r.status).toBe(200);
    expect(calls.coupons[0]).toMatchObject({ amount_off: 500, currency: 'usd', duration: 'once', name: 'SAVE5' });
    expect(calls.promos[0]).toMatchObject({ code: 'SAVE5', promotion: { type: 'coupon', coupon: 'co_new' }, max_redemptions: 100, expires_at: NOW_S + 30 * DAY, restrictions: { first_time_transaction: true } });
    expect(activity[0]).toMatchObject({ actor_id: ADMIN, action: 'promo_create', detail: { code: 'SAVE5', offer: '5.00 usd off on the first payment' } });

    const off = await handleAdminBilling(post({ op: 'active', id: 'promo_1', active: false }), 'promo', deps(fetcher, stripe));
    expect(off.status).toBe(200);
    expect(calls.updates[0]).toMatchObject({ id: 'promo_1', active: false });
    expect(activity[1]).toMatchObject({ action: 'promo_off', detail: { code: 'HELLO' } });
    expect((await handleAdminBilling(post({ op: 'active', id: 'nope', active: false }), 'promo', deps(fetcher, stripe))).status).toBe(400);
  });

  test('a code Stripe refuses: its message, and no discount left behind', async () => {
    const log = jest.fn(async () => undefined);
    const { stripe, calls } = fakeStripe({ promoFails: true });
    const input = parsePromoInput({ code: 'SAVE20', percentOff: 20, duration: 'forever' });
    if (!input.ok) throw new Error(input.error);
    const r = await createPromo(stripe, input.value, { mode: 'test', actorId: ADMIN, log });
    expect(r.status).toBe(400);
    expect(String(r.body.error)).toMatch(/already exists/);
    expect(calls.deleted).toEqual(['co_new']);
    expect(log).not.toHaveBeenCalled();
  });

  test('turning a code on is logged as on', async () => {
    const log = jest.fn(async () => undefined);
    const { stripe } = fakeStripe();
    const r = await setPromoActive(stripe, 'promo_1', true, { mode: 'live', actorId: ADMIN, log });
    expect(r.status).toBe(200);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: 'promo_on' }));
  });
});

// ---------- Billing settings: what's sold, promotion codes, grace ----------

describe('billing settings', () => {
  test('the app and the server read them the same way', () => {
    expect(app.DEFAULT_BILLING_SETTINGS).toEqual(DEFAULT_BILLING_SETTINGS);
    for (const v of [undefined, null, 3, 'x', {}, { monthly: false }, { graceDays: 31 }, { graceDays: 0, preferred: 'yearly', promoCodes: true }, { yearly: 'no' }]) {
      expect(app.parseBillingSettings(v)).toEqual(parseBillingSettings(v));
    }
    expect(parseBillingSettings({ graceDays: 31 }).graceDays).toBe(3);
    expect(parseBillingSettings({ graceDays: 0 }).graceDays).toBe(0);
  });

  test('which plans are offered: yearly needs its price, and something is always for sale', () => {
    const s = (over: Partial<typeof DEFAULT_BILLING_SETTINGS>) => ({ ...DEFAULT_BILLING_SETTINGS, ...over });
    expect(offeredPeriods({ settings: s({}) })).toEqual({ monthly: true, yearly: false, preferred: 'monthly' });
    expect(offeredPeriods({ yearlyPriceId: 'p', settings: s({ preferred: 'yearly' }) })).toEqual({ monthly: true, yearly: true, preferred: 'yearly' });
    expect(offeredPeriods({ yearlyPriceId: 'p', settings: s({ monthly: false }) })).toEqual({ monthly: false, yearly: true, preferred: 'yearly' });
    expect(offeredPeriods({ settings: s({ monthly: false }) })).toEqual({ monthly: true, yearly: false, preferred: 'monthly' });
    expect(offeredPeriods({ yearlyPriceId: 'p', settings: s({ monthly: false, yearly: false }) })).toEqual({ monthly: true, yearly: false, preferred: 'monthly' });
    // The app's preview says the same.
    for (const [settings, yearlySet] of [
      [s({ monthly: false }), true],
      [s({ monthly: false, yearly: false }), true],
      [s({ preferred: 'yearly' }), false],
    ] as const) {
      expect(app.offeredPlans(settings, yearlySet)).toEqual(offeredPeriods({ yearlyPriceId: yearlySet ? 'p' : undefined, settings }));
    }
  });

  function billingDeps(settings = DEFAULT_BILLING_SETTINGS) {
    const created: Stripe.Checkout.SessionCreateParams[] = [];
    const stripe = {
      customers: { create: async () => ({ id: 'cus_new' }) },
      checkout: {
        sessions: {
          create: async (p: Stripe.Checkout.SessionCreateParams) => {
            created.push(p);
            return { url: 'https://checkout.test/s' };
          },
        },
      },
      billingPortal: { sessions: { create: async () => ({ url: 'https://portal.test' }) } },
      subscriptions: { retrieve: async () => ({}) as Stripe.Subscription },
      prices: { retrieve: async (id: string) => ({ id, unit_amount: 499, currency: 'usd', recurring: { interval: 'month', interval_count: 1 } as Stripe.Price.Recurring }) },
      webhooks: { constructEvent: () => ({}) as Stripe.Event },
    } as unknown as StripeApi;
    const d: BillingDeps = {
      stripe,
      store: { customerFor: async () => null, userForCustomer: async () => null, saveCustomer: async () => undefined, setPlan: async () => undefined },
      priceId: 'price_m',
      yearlyPriceId: 'price_y',
      siteUrl: 'https://site.test',
      settings,
    };
    return { d, created };
  }

  test('checkout follows them: no plan that is turned off, promotion codes when on', async () => {
    const off = billingDeps({ ...DEFAULT_BILLING_SETTINGS, monthly: false, promoCodes: true });
    expect((await createCheckout(off.d, { id: 'u', email: '' }, 'monthly')).status).toBe(400);
    expect((await createCheckout(off.d, { id: 'u', email: '' }, 'yearly')).status).toBe(200);
    expect(off.created[0].allow_promotion_codes).toBe(true);
    expect(off.created[0].line_items).toEqual([{ price: 'price_y', quantity: 1 }]);

    const plain = billingDeps();
    await createCheckout(plain.d, { id: 'u', email: '' }, 'monthly');
    expect(plain.created[0].allow_promotion_codes).toBeUndefined();
    const noYearly = billingDeps({ ...DEFAULT_BILLING_SETTINGS, yearly: false });
    expect((await createCheckout(noYearly.d, { id: 'u', email: '' }, 'yearly')).status).toBe(400);
  });

  test('the Plan screen is told what is on offer and which to pick first', async () => {
    clearPriceCache();
    const { d } = billingDeps({ ...DEFAULT_BILLING_SETTINGS, monthly: false });
    const r = await billingOptions(d, { id: 'u' });
    expect(r.body).toMatchObject({ monthly: { available: false, price: null }, yearly: { available: true }, preferred: 'yearly' });
  });

  test('the grace period after a failed payment', () => {
    const pastDue = {
      id: 'sub_1',
      status: 'past_due',
      items: { data: [{ current_period_end: NOW_S + 30 * DAY }] },
    } as unknown as Stripe.Subscription;
    expect(graceSecondsFor({})).toBe(PAYMENT_GRACE_SECONDS);
    expect(graceSecondsFor({ settings: { ...DEFAULT_BILLING_SETTINGS, graceDays: 7 } })).toBe(7 * DAY);
    expect(planFromSubscription(pastDue, NOW_S, new Set(), 7 * DAY)).toEqual({ plan: 'paid', paidUntil: new Date((NOW_S + 7 * DAY) * 1000).toISOString() });
    expect(planFromSubscription(pastDue, NOW_S, new Set(), 0)).toEqual({ plan: 'free', paidUntil: null });
    // A Family subscription keeps Family through the grace period, and none means free at once.
    const familyPastDue = { ...pastDue, items: { data: [{ current_period_end: NOW_S + 30 * DAY, price: { id: 'price_f' } }] } } as unknown as Stripe.Subscription;
    expect(planFromSubscription(familyPastDue, NOW_S, new Set(['price_f']), 7 * DAY)).toEqual({
      plan: 'family',
      paidUntil: new Date((NOW_S + 7 * DAY) * 1000).toISOString(),
    });
    expect(planFromSubscription(familyPastDue, NOW_S, new Set(['price_f']), 0)).toEqual({ plan: 'free', paidUntil: null });
  });

  test('the Family plan can be taken off sale, and checkout refuses it then', async () => {
    clearPriceCache();
    const withFamily = (settings: typeof DEFAULT_BILLING_SETTINGS) => {
      const t = billingDeps(settings);
      t.d.familyPriceId = 'price_f';
      t.d.familyYearlyPriceId = 'price_fy';
      return t;
    };
    const on = withFamily(DEFAULT_BILLING_SETTINGS);
    const offered = await billingOptions(on.d, { id: 'u' });
    expect(offered.body.family).toMatchObject({ monthly: { available: true }, yearly: { available: true } });
    expect((await createCheckout(on.d, { id: 'u', email: '' }, 'monthly', 'family')).status).toBe(200);
    expect(on.created[0].line_items).toEqual([{ price: 'price_f', quantity: 1 }]);

    clearPriceCache();
    const off = withFamily({ ...DEFAULT_BILLING_SETTINGS, family: false });
    const none = await billingOptions(off.d, { id: 'u' });
    expect(none.body.family).toMatchObject({ monthly: { available: false, price: null }, yearly: { available: false, price: null } });
    // The individual plan is still sold.
    expect(none.body).toMatchObject({ monthly: { available: true }, yearly: { available: true } });
    const refused = await createCheckout(off.d, { id: 'u', email: '' }, 'monthly', 'family');
    expect(refused).toEqual({ status: 400, body: { error: 'The Family plan isn’t available right now.', code: 'family_unavailable' } });
    expect(off.created).toHaveLength(0);

    // Monthly off: Family follows the same periods as the individual plan.
    clearPriceCache();
    const yearlyOnly = withFamily({ ...DEFAULT_BILLING_SETTINGS, monthly: false });
    const y = await billingOptions(yearlyOnly.d, { id: 'u' });
    expect(y.body.family).toMatchObject({ monthly: { available: false }, yearly: { available: true }, preferred: 'yearly' });
    expect((await createCheckout(yearlyOnly.d, { id: 'u', email: '' }, 'monthly', 'family')).status).toBe(400);
  });

  test('the Upgrade card picks an offered plan', () => {
    const opts = (monthly: boolean, yearly: boolean, preferred?: 'monthly' | 'yearly'): BillingOptions => ({
      monthly: { available: monthly, price: null },
      yearly: { available: yearly, price: null },
      preferred,
      trialDays: 0,
    });
    expect(chosenPeriod(undefined, null)).toBe('monthly');
    expect(chosenPeriod(opts(true, true, 'yearly'), null)).toBe('yearly');
    expect(chosenPeriod(opts(true, true, 'yearly'), 'monthly')).toBe('monthly');
    expect(chosenPeriod(opts(false, true), null)).toBe('yearly');
    expect(chosenPeriod(opts(false, true), 'monthly')).toBe('yearly');
    expect(chosenPeriod(opts(true, false), 'yearly')).toBe('monthly');
  });
});

// ---------- The app's wording (src/domain/adminBilling.ts) ----------


describe('Revenue and Billing wording', () => {
  test('money', () => {
    expect(words.formatMinor(123456, 'usd')).toBe('$1,234.56');
    expect(words.formatMinor(1234567, 'usd', true)).toBe('$12.3K');
    expect(words.formatMinor(500, 'jpy')).toBe('¥500');
    expect(words.formatMoney({})).toBe('$0.00');
    expect(words.formatMoney({ eur: 500, usd: 1200 })).toBe('$12.00 + €5.00');
    expect(words.scaleMoney({ usd: 499 }, 12)).toEqual({ usd: 5988 });
    expect(words.mainCurrency([{ usd: 100 }, { eur: 150 }, { usd: 100 }])).toBe('usd');
    expect(words.mainCurrency([{}])).toBeNull();
    expect(words.toMinor(4.99, 'usd')).toBe(499);
    expect(words.toMinor(500, 'jpy')).toBe(500);
    expect(words.percent(1, 3)).toBe('33%');
    expect(words.percent(1, 0)).toBeNull();
    expect(words.monthLabel('2026-12')).toBe('Dec 2026');
    expect(words.shortDay('2027-01-05T10:00:00Z')).toBe('Jan 5, 2027');
    expect(words.shortDay(null)).toBe('—');
  });

  test('churn and trials in a sentence', () => {
    expect(words.churnLine({ payingAtStart: 0, left: 0 })).toMatch(/Nobody was paying/);
    expect(words.churnLine({ payingAtStart: 20, left: 2 })).toBe('Of the 20 subscriptions paying 30 days ago, 2 have ended since (10%).');
    expect(words.trialLine({ ended: 0, paid: 0, didNotPay: 0, waiting: 0 })).toMatch(/No free trials/);
    expect(words.trialLine({ ended: 5, paid: 3, didNotPay: 1, waiting: 1 })).toBe(
      '5 free trials ended in the last 90 days: 3 started paying, 1 didn’t (75% became paying). 1 more is still sorting out a payment.',
    );
  });

  test('a failed payment in a line', () => {
    const f = {
      invoiceId: 'in_1',
      customerId: 'cus_1',
      userId: null,
      email: null,
      name: null,
      amount: 499,
      currency: 'usd',
      attempts: 2,
      nextTry: '2026-12-18T00:00:00Z',
      billedAt: '2026-12-12T00:00:00Z',
      subscriptionStatus: 'past_due',
      link: '',
    };
    expect(words.failedLine(f)).toBe('$4.99 owed since Dec 12, 2026 · 2 failed tries · next try Dec 18, 2026 · subscription payment failed, retrying');
    expect(words.failedLine({ ...f, attempts: 1, nextTry: null, subscriptionStatus: null })).toBe('$4.99 owed since Dec 12, 2026 · 1 failed try · no more tries planned');
  });

  test('promotion codes in words', () => {
    const base = { percentOff: 20, amountOff: null, currency: null, duration: 'repeating', months: 3 };
    expect(words.promoOffer(base)).toBe('20% off for 3 months');
    expect(words.promoOffer({ ...base, percentOff: null, amountOff: 500, currency: 'usd', duration: 'once' })).toBe('$5.00 off the first payment');
    expect(words.promoOffer({ ...base, duration: 'forever' })).toBe('20% off every payment');
    const row = {
      ...base,
      id: 'promo_1',
      code: 'X',
      active: true,
      redeemed: 2,
      maxRedemptions: 100,
      expiresAt: '2027-01-05T00:00:00Z',
      firstTimeOnly: true,
      created: '',
      couponId: 'co',
      couponValid: true,
      link: '',
    };
    expect(words.promoLimits(row, NOW.getTime())).toBe('2 of 100 used · ends Jan 5, 2027 · first-time customers only');
    expect(words.promoLimits({ ...row, maxRedemptions: null, expiresAt: '2026-01-01T00:00:00Z', firstTimeOnly: false, couponValid: false }, NOW.getTime())).toBe(
      '2 used · ended Jan 1, 2026 · its discount can’t be used any more',
    );
  });

  test('the new-code form becomes a request the server accepts', () => {
    const f = { ...words.EMPTY_PROMO_FORM, code: ' welcome20 ', value: '20', duration: 'repeating' as const, months: '3', maxUses: '50' };
    const r = words.promoRequest(f);
    expect(r).toEqual({
      ok: true,
      body: { op: 'create', code: 'WELCOME20', percentOff: 20, duration: 'repeating', months: 3, maxRedemptions: 50, expiresInDays: null, firstTimeOnly: false },
    });
    if (r.ok) expect(parsePromoInput(r.body).ok).toBe(true);
    const amount = words.promoRequest({ ...words.EMPTY_PROMO_FORM, code: 'FIVE', kind: 'amount', value: '4,99' });
    expect(amount.ok && amount.body.amountOff).toBe(4.99);
    if (amount.ok) expect(parsePromoInput(amount.body).ok).toBe(true);
    expect(words.promoRequest({ ...f, code: 'a b' }).ok).toBe(false);
    expect(words.promoRequest({ ...f, value: '' }).ok).toBe(false);
    expect(words.promoRequest({ ...f, value: '120' }).ok).toBe(false);
    expect(words.promoRequest({ ...f, months: '40' }).ok).toBe(false);
    expect(words.promoRequest({ ...f, maxUses: '0' }).ok).toBe(false);
    expect(words.promoRequest({ ...f, expiresInDays: 'soon' }).ok).toBe(false);
  });

  test('the activity log describes billing changes', () => {
    expect(
      describeActivity({ action: 'setting', detail: { key: 'billing_options', old: null, new: { monthly: false, yearly: true, preferred: 'yearly', promoCodes: true, graceDays: 7 } } }),
    ).toBe('Selling the plan: monthly plan off, picked first: yearly, promotion codes at checkout on, grace after a failed payment 3 → 7 days');
    expect(describeActivity({ action: 'setting', detail: { key: 'billing_options', old: null, new: { family: false } } })).toBe('Selling the plan: Family plan off');
    expect(describeActivity({ action: 'promo_create', detail: { code: 'SAVE5', offer: '5.00 usd off on the first payment', max_uses: 100, expires_at: '2027-01-14T12:00:00Z', first_time_only: true } })).toBe(
      'Made promotion code SAVE5: 5.00 usd off on the first payment (up to 100 uses, until Jan 14, 2027, first-time customers only)',
    );
    expect(describeActivity({ action: 'promo_off', detail: { code: 'SAVE5' } })).toBe('Turned promotion code SAVE5 off');
    expect(describeActivity({ action: 'promo_on', detail: { code: 'SAVE5' } })).toBe('Turned promotion code SAVE5 on');
  });
});
