// server/billing.ts: Stripe Checkout, the portal, and webhooks, with Stripe and
// Supabase faked. The real SDK is used only to sign and verify webhook payloads,
// which happens offline.

import Stripe from 'stripe';
import {
  applyEvent,
  billingOptions,
  clearPriceCache,
  type BillingDeps,
  type BillingStore,
  createCheckout,
  createPortal,
  type CustomerRow,
  familyPriceIds,
  handleWebhook,
  isPaidStatus,
  parsePeriod,
  parseTier,
  parseTrialDays,
  PAYMENT_GRACE_SECONDS,
  planFromSubscription,
  type PlanUpdate,
  RENEWAL_SLACK_SECONDS,
  type StripeApi,
  supabaseBillingStore,
  trialEligible,
  AccountGoneError,
} from '../server/billing';
import { signedInUser } from '../server/auth';

const SECRET = 'whsec_test_secret';
const real = new Stripe('sk_test_not_a_real_key');
const NOW = 1_800_000_000; // seconds
const END = NOW + 30 * 86_400;
const iso = (s: number) => new Date(s * 1000).toISOString();

function sub(over: Partial<Stripe.Subscription> = {}): Stripe.Subscription {
  return {
    id: 'sub_1',
    object: 'subscription',
    customer: 'cus_1',
    status: 'active',
    cancel_at_period_end: false,
    metadata: { supabase_user_id: 'user-1' },
    items: { object: 'list', data: [{ current_period_end: END } as Stripe.SubscriptionItem], has_more: false, url: '' },
    ...over,
  } as Stripe.Subscription;
}

function event(type: string, object: object, created = NOW, id = 'evt_1'): Stripe.Event {
  return { id, object: 'event', type, created, data: { object } } as unknown as Stripe.Event;
}

function memoryStore(rows: CustomerRow[] = []) {
  const customers = new Map(rows.map((r) => [r.user_id, r]));
  const plans = new Map<string, PlanUpdate>();
  const store: BillingStore = {
    async customerFor(userId) {
      return customers.get(userId) ?? null;
    },
    async userForCustomer(customerId) {
      return [...customers.values()].find((r) => r.stripe_customer_id === customerId)?.user_id ?? null;
    },
    async saveCustomer(row) {
      customers.set(row.user_id, { ...customers.get(row.user_id), ...row });
    },
    async setPlan(userId, u) {
      plans.set(userId, u);
    },
  };
  return { store, customers, plans };
}

function fakeStripe(current: () => Stripe.Subscription = () => sub()) {
  const calls = { customers: [] as unknown[], checkout: [] as Stripe.Checkout.SessionCreateParams[], portal: [] as unknown[], retrieve: [] as string[], prices: [] as string[] };
  const stripe: StripeApi = {
    customers: {
      async create(p) {
        calls.customers.push(p);
        return { id: 'cus_new' };
      },
    },
    checkout: {
      sessions: {
        async create(p) {
          calls.checkout.push(p);
          return { url: 'https://checkout.stripe.com/c/pay/cs_test_1' };
        },
      },
    },
    billingPortal: {
      sessions: {
        async create(p) {
          calls.portal.push(p);
          return { url: 'https://billing.stripe.com/p/session/test_1' };
        },
      },
    },
    subscriptions: {
      async retrieve(id) {
        calls.retrieve.push(id);
        return current();
      },
    },
    prices: {
      async retrieve(id) {
        calls.prices.push(id);
        if (id === 'price_broken') throw new Error('No such price');
        const yearly = id === 'price_yearly' || id === 'price_family_yearly';
        const family = id.startsWith('price_family');
        const amount = family ? (yearly ? 6990 : 699) : yearly ? 3990 : 399;
        return { id, unit_amount: amount, currency: 'usd', recurring: { interval: yearly ? 'year' : 'month', interval_count: 1 } as Stripe.Price.Recurring };
      },
    },
    // Real verification (pure crypto, no network).
    webhooks: { constructEvent: (payload, header, secret) => real.webhooks.constructEvent(payload, header, secret) },
  };
  return { stripe, calls };
}

function setup(rows: CustomerRow[] = [], current?: () => Stripe.Subscription, extra: Partial<BillingDeps> = {}) {
  const s = memoryStore(rows);
  const f = fakeStripe(current);
  const deps: BillingDeps = { stripe: f.stripe, store: s.store, priceId: 'price_monthly', siteUrl: 'https://fridgechef.example/', ...extra };
  return { ...s, ...f, deps };
}

const linked: CustomerRow = { user_id: 'user-1', stripe_customer_id: 'cus_1' };

describe('plan from a subscription', () => {
  it('active and trialing are paid until the period ends, plus a day of slack', () => {
    expect(planFromSubscription(sub(), NOW)).toEqual({ plan: 'paid', paidUntil: iso(END + RENEWAL_SLACK_SECONDS) });
    expect(planFromSubscription(sub({ status: 'trialing' }), NOW).plan).toBe('paid');
  });

  it('cancelling at period end stays paid until then', () => {
    expect(planFromSubscription(sub({ cancel_at_period_end: true }), NOW)).toEqual({ plan: 'paid', paidUntil: iso(END + RENEWAL_SLACK_SECONDS) });
  });

  it('a failed payment keeps a short grace from when it happened', () => {
    expect(planFromSubscription(sub({ status: 'past_due' }), NOW)).toEqual({ plan: 'paid', paidUntil: iso(NOW + PAYMENT_GRACE_SECONDS) });
  });

  it.each(['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused'] as const)('%s is free', (status) => {
    expect(planFromSubscription(sub({ status }), NOW)).toEqual({ plan: 'free', paidUntil: null });
  });
});

describe('checkout', () => {
  const user = { id: 'user-1', email: 'cook@example.com' };

  it('makes a Stripe customer once, saves the link, and opens subscription Checkout', async () => {
    const t = setup();
    const out = await createCheckout(t.deps, user);
    expect(out).toEqual({ status: 200, body: { url: 'https://checkout.stripe.com/c/pay/cs_test_1' } });
    expect(t.calls.customers).toEqual([{ email: 'cook@example.com', metadata: { supabase_user_id: 'user-1' } }]);
    expect(t.customers.get('user-1')).toEqual({ user_id: 'user-1', stripe_customer_id: 'cus_new' });
    expect(t.calls.checkout[0]).toEqual({
      mode: 'subscription',
      customer: 'cus_new',
      client_reference_id: 'user-1',
      line_items: [{ price: 'price_monthly', quantity: 1 }],
      subscription_data: { metadata: { supabase_user_id: 'user-1', plan: 'individual' } },
      success_url: 'https://fridgechef.example/my-plan?checkout=success',
      cancel_url: 'https://fridgechef.example/my-plan?checkout=cancelled',
    });

    await createCheckout(t.deps, user);
    expect(t.calls.customers).toHaveLength(1);
    expect(t.calls.checkout[1].customer).toBe('cus_new');
  });

  it('refuses a second subscription', async () => {
    const t = setup([{ ...linked, stripe_subscription_id: 'sub_1', subscription_status: 'active' }]);
    expect((await createCheckout(t.deps, user)).status).toBe(409);
    expect(t.calls.checkout).toHaveLength(0);
  });

  it('lets someone whose subscription ended buy again with the same customer', async () => {
    const t = setup([{ ...linked, stripe_subscription_id: 'sub_old', subscription_status: 'canceled' }]);
    expect((await createCheckout(t.deps, user)).status).toBe(200);
    expect(t.calls.customers).toHaveLength(0);
    expect(t.calls.checkout[0].customer).toBe('cus_1');
  });
});

describe('yearly plan', () => {
  const user = { id: 'user-1', email: 'cook@example.com' };
  const withYearly = { yearlyPriceId: 'price_yearly' };

  it('reads the period from the body, defaulting to monthly, and rejects anything else', () => {
    expect(parsePeriod({})).toBe('monthly');
    expect(parsePeriod(null)).toBe('monthly');
    expect(parsePeriod({ plan: 'monthly' })).toBe('monthly');
    expect(parsePeriod({ plan: 'yearly' })).toBe('yearly');
    expect(parsePeriod({ plan: 'price_cheap' })).toBeNull();
    expect(parsePeriod({ plan: 12 })).toBeNull();
  });

  it('maps "yearly" to STRIPE_PRICE_ID_YEARLY on the server', async () => {
    const t = setup([], undefined, withYearly);
    expect((await createCheckout(t.deps, user, 'yearly')).status).toBe(200);
    expect(t.calls.checkout[0].line_items).toEqual([{ price: 'price_yearly', quantity: 1 }]);
    await createCheckout(t.deps, user, 'monthly');
    expect(t.calls.checkout[1].line_items).toEqual([{ price: 'price_monthly', quantity: 1 }]);
  });

  it('never takes a price id from the client', async () => {
    const t = setup([], undefined, withYearly);
    const out = await createCheckout(t.deps, user, parsePeriod({ plan: 'price_attacker', price: 'price_attacker' }));
    expect(out.status).toBe(400);
    expect(t.calls.checkout).toHaveLength(0);
    expect(t.calls.customers).toHaveLength(0);
  });

  it('rejects yearly with a clear 400 when STRIPE_PRICE_ID_YEARLY is unset', async () => {
    const t = setup();
    const out = await createCheckout(t.deps, user, 'yearly');
    expect(out.status).toBe(400);
    expect(String(out.body.error)).toMatch(/yearly/i);
    expect(t.calls.checkout).toHaveLength(0);
  });
});

describe('free trial', () => {
  const user = { id: 'user-1', email: 'cook@example.com' };
  const trial = { trialDays: 7 };

  it('parses STRIPE_TRIAL_DAYS: unset, 0 or junk is no trial; capped at Stripe\'s 730', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseTrialDays(undefined)).toBe(0);
    expect(parseTrialDays('')).toBe(0);
    expect(parseTrialDays('0')).toBe(0);
    expect(parseTrialDays(' 7 ')).toBe(7);
    expect(parseTrialDays('7.5')).toBe(0);
    expect(parseTrialDays('-3')).toBe(0);
    expect(parseTrialDays('seven')).toBe(0);
    expect(parseTrialDays('9999')).toBe(730);
    warn.mockRestore();
  });

  it('is only for people who never had a subscription', () => {
    expect(trialEligible(null)).toBe(true);
    expect(trialEligible(linked)).toBe(true); // opened Checkout once, never finished
    expect(trialEligible({ ...linked, stripe_subscription_id: 'sub_old', subscription_status: 'canceled' })).toBe(false);
    expect(trialEligible({ ...linked, subscription_status: 'canceled' })).toBe(false);
  });

  it('a first-time subscriber gets the trial, with a card required up front', async () => {
    const t = setup([], undefined, trial);
    await createCheckout(t.deps, user);
    expect(t.calls.checkout[0]).toMatchObject({
      payment_method_collection: 'always',
      subscription_data: {
        metadata: { supabase_user_id: 'user-1' },
        trial_period_days: 7,
        trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
      },
    });
  });

  it('a cancelled subscriber gets no second trial', async () => {
    const t = setup([{ ...linked, stripe_subscription_id: 'sub_old', subscription_status: 'canceled' }], undefined, trial);
    await createCheckout(t.deps, user, 'monthly');
    expect(t.calls.checkout[0].subscription_data).toEqual({ metadata: { supabase_user_id: 'user-1', plan: 'individual' } });
    expect(t.calls.checkout[0].payment_method_collection).toBeUndefined();
  });

  it('no trial when STRIPE_TRIAL_DAYS is unset', async () => {
    const t = setup();
    await createCheckout(t.deps, user);
    expect(t.calls.checkout[0].subscription_data).toEqual({ metadata: { supabase_user_id: 'user-1', plan: 'individual' } });
  });

  it('someone already trialing counts as paid and cannot check out again', async () => {
    expect(isPaidStatus('trialing')).toBe(true);
    const t = setup([{ ...linked, stripe_subscription_id: 'sub_1', subscription_status: 'trialing' }], undefined, trial);
    expect((await createCheckout(t.deps, user)).status).toBe(409);
  });

  it('a trialing subscription webhook makes the person paid until the trial ends', async () => {
    const trialEnd = NOW + 7 * 86_400;
    const trialing = sub({ status: 'trialing', items: { object: 'list', data: [{ current_period_end: trialEnd } as Stripe.SubscriptionItem], has_more: false, url: '' } });
    const t = setup([linked], () => trialing, trial);
    const out = await applyEvent(t.deps, event('customer.subscription.updated', trialing));
    expect(out.body.plan).toBe('paid');
    expect(t.plans.get('user-1')).toEqual({ plan: 'paid', paidUntil: iso(trialEnd + RENEWAL_SLACK_SECONDS) });
    expect(t.customers.get('user-1')).toMatchObject({ subscription_status: 'trialing', current_period_end: iso(trialEnd) });
    // ...and that recorded subscription rules out another trial.
    expect(trialEligible(t.customers.get('user-1') ?? null)).toBe(false);
  });
});

describe('billing options', () => {
  beforeEach(() => clearPriceCache());

  it('reports prices, whether yearly exists, and the trial this person gets', async () => {
    const t = setup([], undefined, { yearlyPriceId: 'price_yearly', trialDays: 7 });
    expect(await billingOptions(t.deps, { id: 'user-1' })).toEqual({
      status: 200,
      body: {
        monthly: { available: true, price: { amount: 399, currency: 'usd', interval: 'month', intervalCount: 1 } },
        yearly: { available: true, price: { amount: 3990, currency: 'usd', interval: 'year', intervalCount: 1 } },
        preferred: 'monthly',
        family: { monthly: { available: false, price: null }, yearly: { available: false, price: null }, preferred: 'monthly' },
        trialDays: 7,
      },
    });
  });

  it('hides yearly when unset, and offers no trial to a past subscriber', async () => {
    const t = setup([{ ...linked, stripe_subscription_id: 'sub_old', subscription_status: 'canceled' }], undefined, { trialDays: 7 });
    const out = await billingOptions(t.deps, { id: 'user-1' });
    expect(out.body.yearly).toEqual({ available: false, price: null });
    expect(out.body.trialDays).toBe(0);
    expect(t.calls.prices).toEqual(['price_monthly']);
  });

  it('caches prices, and a price Stripe can\'t read is null rather than an error', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const t = setup([], undefined, { priceId: 'price_broken', yearlyPriceId: 'price_yearly' });
    const out = await billingOptions(t.deps, { id: 'user-1' });
    expect(out.status).toBe(200);
    expect(out.body.monthly).toEqual({ available: true, price: null });
    await billingOptions(t.deps, { id: 'user-1' });
    expect(t.calls.prices.filter((p) => p === 'price_yearly')).toHaveLength(1);
    warn.mockRestore();
  });
});

describe('customer portal', () => {
  it('opens the portal for a linked customer and returns to the plan page', async () => {
    const t = setup([linked]);
    expect(await createPortal(t.deps, { id: 'user-1' })).toEqual({ status: 200, body: { url: 'https://billing.stripe.com/p/session/test_1' } });
    expect(t.calls.portal).toEqual([{ customer: 'cus_1', return_url: 'https://fridgechef.example/my-plan' }]);
  });

  it('404s for someone who never paid', async () => {
    expect((await createPortal(setup().deps, { id: 'user-2' })).status).toBe(404);
  });
});

describe('webhook signature', () => {
  const payload = JSON.stringify(event('customer.subscription.updated', sub()));

  it('accepts a correctly signed event and sets the plan', async () => {
    const t = setup([linked]);
    const header = real.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    const out = await handleWebhook(t.deps, payload, header, SECRET);
    expect(out).toEqual({ status: 200, body: { received: true, plan: 'paid' } });
    expect(t.plans.get('user-1')?.plan).toBe('paid');
  });

  it('rejects a wrong secret, a changed body, and a missing header, without touching plans', async () => {
    const t = setup([linked]);
    const bad = real.webhooks.generateTestHeaderString({ payload, secret: 'whsec_other' });
    expect((await handleWebhook(t.deps, payload, bad, SECRET)).status).toBe(400);
    const good = real.webhooks.generateTestHeaderString({ payload, secret: SECRET });
    expect((await handleWebhook(t.deps, payload.replace('active', 'trialing'), good, SECRET)).status).toBe(400);
    expect((await handleWebhook(t.deps, payload, null, SECRET)).status).toBe(400);
    expect(t.plans.size).toBe(0);
    expect(t.calls.retrieve).toHaveLength(0);
  });
});

describe('webhook events', () => {
  it('checkout completed links the customer and makes the person paid', async () => {
    const t = setup([], () => sub({ customer: 'cus_new', metadata: {} }));
    const session = { object: 'checkout.session', mode: 'subscription', subscription: 'sub_1', customer: 'cus_new', client_reference_id: 'user-1' };
    await applyEvent(t.deps, event('checkout.session.completed', session));
    expect(t.calls.retrieve).toEqual(['sub_1']);
    expect(t.plans.get('user-1')).toEqual({ plan: 'paid', paidUntil: iso(END + RENEWAL_SLACK_SECONDS) });
    expect(t.customers.get('user-1')).toMatchObject({ stripe_customer_id: 'cus_new', stripe_subscription_id: 'sub_1', subscription_status: 'active', current_period_end: iso(END) });
  });

  it('ignores one-off (non-subscription) checkouts and events we do not handle', async () => {
    const t = setup([linked]);
    await applyEvent(t.deps, event('checkout.session.completed', { mode: 'payment', client_reference_id: 'user-1' }));
    await applyEvent(t.deps, event('customer.created', { id: 'cus_1' }));
    expect(t.plans.size).toBe(0);
    expect(t.calls.retrieve).toHaveLength(0);
  });

  it('subscription deleted makes the person free', async () => {
    const t = setup([{ ...linked, stripe_subscription_id: 'sub_1' }], () => sub({ status: 'canceled' }));
    await applyEvent(t.deps, event('customer.subscription.deleted', sub({ status: 'canceled' })));
    expect(t.plans.get('user-1')).toEqual({ plan: 'free', paidUntil: null });
  });

  it('invoice payment failed gives a grace period, found through the customer link', async () => {
    const t = setup([linked], () => sub({ status: 'past_due', metadata: {} }));
    const invoice = { object: 'invoice', customer: 'cus_1', parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1' } } };
    await applyEvent(t.deps, event('invoice.payment_failed', invoice));
    expect(t.plans.get('user-1')).toEqual({ plan: 'paid', paidUntil: iso(NOW + PAYMENT_GRACE_SECONDS) });
  });

  it('is idempotent: the same event twice, or a stale event, gives the latest state', async () => {
    let current = sub({ status: 'canceled' });
    const t = setup([linked], () => current);
    // A stale "updated: active" event arrives after the subscription was cancelled.
    const stale = event('customer.subscription.updated', sub({ status: 'active' }));
    await applyEvent(t.deps, stale);
    await applyEvent(t.deps, stale);
    expect(t.plans.get('user-1')).toEqual({ plan: 'free', paidUntil: null });
    current = sub();
    await applyEvent(t.deps, stale);
    await applyEvent(t.deps, stale);
    expect(t.plans.get('user-1')?.plan).toBe('paid');
  });

  it('an old subscription ending does not downgrade a newer live one', async () => {
    const t = setup([{ ...linked, stripe_subscription_id: 'sub_new', subscription_status: 'active' }], () => sub({ id: 'sub_old', status: 'canceled' }));
    const out = await applyEvent(t.deps, event('customer.subscription.deleted', sub({ id: 'sub_old', status: 'canceled' })));
    expect(out.body.ignored).toBe('older subscription');
    expect(t.plans.size).toBe(0);
  });

  it('a subscription for a customer we do not know is acknowledged and ignored', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const t = setup([], () => sub({ customer: 'cus_stranger', metadata: {} }));
    const out = await applyEvent(t.deps, event('customer.subscription.updated', sub({ customer: 'cus_stranger', metadata: {} })));
    expect(out.status).toBe(200);
    expect(t.plans.size).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('Supabase billing store', () => {
  function fakeFetch(rows: unknown[] = [], status = 200) {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(status < 300 ? JSON.stringify(rows) : 'nope', { status });
    }) as unknown as typeof fetch;
    return { f, calls };
  }

  it('upserts user_plans with the server key', async () => {
    const { f, calls } = fakeFetch();
    await supabaseBillingStore('https://x.supabase.co/', 'sb_secret_abc', f).setPlan('user-1', { plan: 'paid', paidUntil: '2027-01-01T00:00:00.000Z' });
    expect(calls[0].url).toBe('https://x.supabase.co/rest/v1/user_plans?on_conflict=user_id');
    expect(calls[0].init.method).toBe('POST');
    expect((calls[0].init.headers as Record<string, string>).apikey).toBe('sb_secret_abc');
    expect(JSON.parse(calls[0].init.body as string)).toMatchObject({ user_id: 'user-1', plan: 'paid', paid_until: '2027-01-01T00:00:00.000Z' });
  });

  it('finds the user for a customer, and throws on errors so Stripe retries', async () => {
    const ok = fakeFetch([{ user_id: 'user-1' }]);
    expect(await supabaseBillingStore('https://x.supabase.co', 'k', ok.f).userForCustomer('cus_1')).toBe('user-1');
    expect(ok.calls[0].url).toContain('billing_customers?select=user_id&stripe_customer_id=eq.cus_1');
    const down = fakeFetch([], 500);
    await expect(supabaseBillingStore('https://x.supabase.co', 'k', down.f).setPlan('u', { plan: 'free', paidUntil: null })).rejects.toThrow('500');
  });

  it('says so when the account was deleted (Admin → People): its rows point at no one', async () => {
    const gone = (async () =>
      new Response(JSON.stringify({ code: '23503', message: 'insert or update on table "user_plans" violates foreign key constraint' }), { status: 409 })) as unknown as typeof fetch;
    const store = supabaseBillingStore('https://x.supabase.co', 'k', gone);
    await expect(store.setPlan('user-9', { plan: 'free', paidUntil: null })).rejects.toBeInstanceOf(AccountGoneError);
    await expect(store.saveCustomer({ user_id: 'user-9', stripe_customer_id: 'cus_9' })).rejects.toBeInstanceOf(AccountGoneError);
    // Any other conflict is still an error, so Stripe tries again.
    const other = (async () => new Response(JSON.stringify({ code: '23505' }), { status: 409 })) as unknown as typeof fetch;
    await expect(supabaseBillingStore('https://x.supabase.co', 'k', other).setPlan('user-9', { plan: 'free', paidUntil: null })).rejects.not.toBeInstanceOf(
      AccountGoneError,
    );
  });
});

describe('a deleted account', () => {
  it('an event about it is acknowledged and ignored, so Stripe stops retrying', async () => {
    const t = setup([linked], () => sub({ status: 'canceled' }));
    t.deps.store = {
      ...t.deps.store,
      saveCustomer: async (row) => {
        throw new AccountGoneError(row.user_id);
      },
      setPlan: async (userId) => {
        throw new AccountGoneError(userId);
      },
    };
    const out = await applyEvent(t.deps, event('customer.subscription.deleted', sub({ status: 'canceled' })));
    expect(out).toEqual({ status: 200, body: { received: true, ignored: 'account deleted' } });
  });

  it('other store errors still fail, so Stripe tries again', async () => {
    const t = setup([linked], () => sub());
    t.deps.store = {
      ...t.deps.store,
      setPlan: async () => {
        throw new Error('Supabase user_plans 500');
      },
    };
    await expect(applyEvent(t.deps, event('customer.subscription.updated', sub()))).rejects.toThrow('500');
  });
});

describe('family plan', () => {
  const user = { id: 'user-1', email: 'cook@example.com' };
  const family = { familyPriceId: 'price_family', familyYearlyPriceId: 'price_family_yearly', yearlyPriceId: 'price_yearly' };
  const familySub = (priceId = 'price_family') =>
    sub({ items: { object: 'list', data: [{ current_period_end: END, price: { id: priceId } } as Stripe.SubscriptionItem], has_more: false, url: '' } });

  it('reads the plan from the body: missing is Individual, anything odd is refused', () => {
    expect(parseTier({})).toBe('individual');
    expect(parseTier(null)).toBe('individual');
    expect(parseTier({ tier: 'family' })).toBe('family');
    expect(parseTier({ tier: 'individual' })).toBe('individual');
    expect(parseTier({ tier: 'price_family' })).toBeNull();
  });

  it('checks out the Family monthly or yearly price, picked on the server', async () => {
    const t = setup([], undefined, family);
    expect((await createCheckout(t.deps, user, 'monthly', 'family')).status).toBe(200);
    expect(t.calls.checkout[0].line_items).toEqual([{ price: 'price_family', quantity: 1 }]);
    expect(t.calls.checkout[0].subscription_data?.metadata).toEqual({ supabase_user_id: 'user-1', plan: 'family' });
    await createCheckout(t.deps, user, 'yearly', 'family');
    expect(t.calls.checkout[1].line_items).toEqual([{ price: 'price_family_yearly', quantity: 1 }]);
  });

  it('refuses Family when it is not set up, and an unknown plan', async () => {
    const t = setup();
    expect(await createCheckout(t.deps, user, 'monthly', 'family')).toEqual({ status: 400, body: { error: 'The Family plan isn’t available right now.', code: 'family_unavailable' } });
    expect((await createCheckout(t.deps, user, 'monthly', null)).status).toBe(400);
    const noYearly = setup([], undefined, { familyPriceId: 'price_family' });
    expect((await createCheckout(noYearly.deps, user, 'yearly', 'family')).status).toBe(400);
    expect(t.calls.checkout).toHaveLength(0);
  });

  it('does not charge someone their household already covers', async () => {
    const t = setup([], undefined, family);
    t.store.planStatus = async () => ({ plan: 'family', source: 'household' });
    expect(await createCheckout(t.deps, user, 'monthly', 'family')).toEqual({ status: 409, body: { error: 'Your household’s Family plan already covers you.', code: 'household_covers' } });
    expect((await createCheckout(t.deps, user, 'monthly', 'individual')).status).toBe(409);
    expect(t.calls.checkout).toHaveLength(0);
    // Their own plan, or a status that can't be read (before 0014), doesn't block.
    t.store.planStatus = async () => ({ plan: 'free', source: 'none' });
    expect((await createCheckout(t.deps, user, 'monthly', 'family')).status).toBe(200);
    t.store.planStatus = async () => null;
    expect((await createCheckout(t.deps, user, 'monthly', 'family')).status).toBe(200);
  });

  it('a Family subscription makes the plan "family"; an Individual one stays "paid"', async () => {
    expect(familyPriceIds(family)).toEqual(new Set(['price_family', 'price_family_yearly']));
    expect(planFromSubscription(familySub(), NOW, familyPriceIds(family))).toEqual({ plan: 'family', paidUntil: iso(END + RENEWAL_SLACK_SECONDS) });
    expect(planFromSubscription(familySub('price_family_yearly'), NOW, familyPriceIds(family)).plan).toBe('family');
    expect(planFromSubscription(familySub('price_monthly'), NOW, familyPriceIds(family)).plan).toBe('paid');
    // Past due keeps the plan through the grace period; cancelled is free.
    expect(planFromSubscription(familySub(), NOW, familyPriceIds(family)).plan).toBe('family');
    expect(planFromSubscription({ ...familySub(), status: 'past_due' } as Stripe.Subscription, NOW, familyPriceIds(family)).plan).toBe('family');
    expect(planFromSubscription({ ...familySub(), status: 'canceled' } as Stripe.Subscription, NOW, familyPriceIds(family)).plan).toBe('free');
  });

  it('webhooks set "family", and switching plans in the portal switches it back', async () => {
    let current = familySub();
    const t = setup([linked], () => current, family);
    await applyEvent(t.deps, event('customer.subscription.updated', current));
    expect(t.plans.get('user-1')?.plan).toBe('family');
    current = familySub('price_monthly');
    await applyEvent(t.deps, event('customer.subscription.updated', current, NOW + 60, 'evt_2'));
    expect(t.plans.get('user-1')?.plan).toBe('paid');
  });

  it('offers Family prices only when set', async () => {
    clearPriceCache();
    const t = setup([], undefined, family);
    const out = await billingOptions(t.deps, { id: 'user-1' });
    expect(out.body.family).toEqual({
      monthly: { available: true, price: { amount: 699, currency: 'usd', interval: 'month', intervalCount: 1 } },
      yearly: { available: true, price: { amount: 6990, currency: 'usd', interval: 'year', intervalCount: 1 } },
      preferred: 'monthly',
    });
  });

  it('reads plan_status with the server key, and returns null when it is missing', async () => {
    const calls: { url: string; body: string }[] = [];
    const ok = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) });
      return Response.json({ plan: 'family', source: 'household', pool: 'someone', payer: 'someone' });
    }) as unknown as typeof fetch;
    expect(await supabaseBillingStore('https://x.supabase.co', 'k', ok).planStatus!('user-1')).toEqual({ plan: 'family', source: 'household' });
    expect(calls[0]).toEqual({ url: 'https://x.supabase.co/rest/v1/rpc/plan_status', body: JSON.stringify({ p_user: 'user-1' }) });
    const missing = (async () => new Response('{"code":"PGRST202"}', { status: 404 })) as unknown as typeof fetch;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await supabaseBillingStore('https://x.supabase.co', 'k', missing).planStatus!('user-1')).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('signed-in user', () => {
  const req = (auth?: string) => new Request('https://site/api/billing/checkout', { method: 'POST', headers: auth ? { authorization: auth } : {} });

  it('asks Supabase who the token belongs to', async () => {
    const f = (async () => Response.json({ id: 'user-1', email: 'Cook@Example.com' })) as unknown as typeof fetch;
    expect(await signedInUser(req('Bearer tok'), 'https://x.supabase.co', 'anon', f)).toEqual({ id: 'user-1', email: 'cook@example.com' });
  });

  it('is null without a token or when Supabase says no', async () => {
    const no = (async () => new Response('', { status: 401 })) as unknown as typeof fetch;
    expect(await signedInUser(req(), 'https://x.supabase.co', 'anon', no)).toBeNull();
    expect(await signedInUser(req('Bearer bad'), 'https://x.supabase.co', 'anon', no)).toBeNull();
  });
});
