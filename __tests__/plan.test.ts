// src/domain/plan.ts: the Plan screen's numbers.

import {
  amountFromLabel,
  type BillingOptions,
  checkoutReturnMessage,
  DEFAULT_LIMITS,
  effectivePlan,
  formatPrice,
  isPaidPlan,
  type MyPlan,
  paidPerks,
  priceLabel,
  pricesFor,
  savingsFor,
  summarizePlan,
  upgradeLabel,
  utcDay,
  yearlySavings,
} from '../src/domain/plan';

const now = new Date('2026-12-13T15:00:00Z');

describe('effective plan', () => {
  it('matches use_quota(): paid only while paid_until is unset or ahead', () => {
    expect(effectivePlan(null, now)).toBe('free');
    expect(effectivePlan({ plan: 'free', paid_until: null }, now)).toBe('free');
    expect(effectivePlan({ plan: 'paid', paid_until: null }, now)).toBe('paid');
    expect(effectivePlan({ plan: 'paid', paid_until: '2027-01-01T00:00:00Z' }, now)).toBe('paid');
    expect(effectivePlan({ plan: 'paid', paid_until: '2026-12-01T00:00:00Z' }, now)).toBe('free');
    expect(effectivePlan({ plan: 'family', paid_until: null }, now)).toBe('family');
    expect(effectivePlan({ plan: 'family', paid_until: '2026-12-01T00:00:00Z' }, now)).toBe('free');
    expect([isPaidPlan('free'), isPaidPlan('paid'), isPaidPlan('family')]).toEqual([false, true, true]);
  });

  it('counts the day in UTC', () => {
    expect(utcDay(new Date('2026-12-13T23:30:00-05:00'))).toBe('2026-12-14');
  });
});

describe('plan summary', () => {
  it('shows today\'s use against the current plan, and the paid limit', () => {
    const s = summarizePlan({ plan: null, limits: DEFAULT_LIMITS, usage: [{ kind: 'ai', used: 7 }], billing: null, now });
    expect(s.plan).toBe('free');
    expect(s.usage).toEqual([
      { kind: 'ai', label: 'AI requests', used: 7, limit: 3, period: 'day', paidLimit: 15 },
      { kind: 'site_search', label: 'Recipe-site searches', used: 0, limit: 2, period: 'month', paidLimit: 10 },
      { kind: 'youtube_search', label: 'YouTube searches', used: 0, limit: 5, period: 'day', paidLimit: 50 },
    ]);
    expect(s.canManage).toBe(false);
  });

  it('uses the limits from Supabase when they changed', () => {
    const limits = DEFAULT_LIMITS.map((l) => (l.plan === 'free' && l.kind === 'ai' ? { ...l, daily_limit: 10 } : l));
    expect(summarizePlan({ plan: null, limits, usage: [], billing: null, now }).usage[0].limit).toBe(10);
    expect(paidPerks(limits)[0]).toBe('15 AI requests a day (free: 10)');
  });

  it('says when a subscription renews, ends, or needs a new card', () => {
    const plan = { plan: 'paid' as const, paid_until: '2027-01-06T00:00:00Z' };
    const billing = { subscription_status: 'active', cancel_at_period_end: false, current_period_end: '2027-01-05T00:00:00Z' };
    const active = summarizePlan({ plan, limits: [], usage: [], billing, now });
    expect(active).toMatchObject({ plan: 'paid', canManage: true, billingNote: 'Renews Jan 5.' });
    expect(active.usage[0].limit).toBe(15);
    expect(summarizePlan({ plan, limits: [], usage: [], billing: { ...billing, cancel_at_period_end: true }, now }).billingNote).toBe('Cancelled. Paid until Jan 5.');
    expect(summarizePlan({ plan, limits: [], usage: [], billing: { ...billing, subscription_status: 'past_due' }, now }).billingNote).toMatch(/payment didn/);
  });

  it('a lapsed paid plan shows as free', () => {
    const s = summarizePlan({ plan: { plan: 'paid', paid_until: '2026-12-01T00:00:00Z' }, limits: [], usage: [], billing: null, now });
    expect(s.plan).toBe('free');
    expect(s.paidUntil).toBeNull();
  });
});

describe('checkout return and price', () => {
  it('explains what happened at Checkout', () => {
    expect(checkoutReturnMessage('success')?.tone).toBe('ok');
    expect(checkoutReturnMessage(['cancelled'])?.text).toMatch(/weren.t charged/);
    expect(checkoutReturnMessage(undefined)).toBeUndefined();
    expect(checkoutReturnMessage('other')).toBeUndefined();
  });

  it('shows the configured price or nothing', () => {
    expect(priceLabel(' $3.99/month ')).toBe('$3.99/month');
    expect(priceLabel('')).toBeUndefined();
    expect(priceLabel(undefined)).toBeUndefined();
  });
});

describe('free trial on the plan screen', () => {
  const plan = { plan: 'paid' as const, paid_until: '2026-12-21T00:00:00Z' };

  it('a trial counts as paid and says when it ends', () => {
    const billing = { subscription_status: 'trialing', cancel_at_period_end: false, current_period_end: '2026-12-20T00:00:00Z' };
    const s = summarizePlan({ plan, limits: DEFAULT_LIMITS, usage: [], billing, now });
    expect(s.plan).toBe('paid');
    expect(s.trialing).toBe(true);
    expect(s.usage[0].limit).toBe(15);
    expect(s.billingNote).toMatch(/^Trial ends Dec 20\./);
  });

  it('a cancelled trial says paid features last until the trial end', () => {
    const billing = { subscription_status: 'trialing', cancel_at_period_end: true, current_period_end: '2026-12-20T00:00:00Z' };
    expect(summarizePlan({ plan, limits: DEFAULT_LIMITS, usage: [], billing, now }).billingNote).toBe('Trial cancelled. Paid features until Dec 20.');
  });

  it('active is not a trial', () => {
    const billing = { subscription_status: 'active', cancel_at_period_end: false, current_period_end: '2026-12-20T00:00:00Z' };
    expect(summarizePlan({ plan, limits: DEFAULT_LIMITS, usage: [], billing, now }).trialing).toBe(false);
  });

  it('button wording mentions the trial only when one applies', () => {
    expect(upgradeLabel(7, 'monthly')).toBe('Start 7-day free trial');
    expect(upgradeLabel(14, 'yearly')).toBe('Start 14-day free trial');
    expect(upgradeLabel(0, 'monthly')).toBe('Upgrade');
    expect(upgradeLabel(0, 'yearly')).toBe('Upgrade (yearly)');
  });
});

describe('monthly vs yearly', () => {
  const opts = (m: number, y: number, currency = 'usd'): BillingOptions => ({
    monthly: { available: true, price: { amount: m, currency, interval: 'month', intervalCount: 1 } },
    yearly: { available: true, price: { amount: y, currency, interval: 'year', intervalCount: 1 } },
    trialDays: 0,
  });

  it('formats prices', () => {
    expect(formatPrice({ amount: 399, currency: 'usd', interval: 'month', intervalCount: 1 })).toBe('$3.99/month');
    expect(formatPrice({ amount: 4000, currency: 'usd', interval: 'year', intervalCount: 1 })).toBe('$40/year');
    expect(formatPrice({ amount: 500, currency: 'jpy', interval: 'month', intervalCount: 1 })).toBe('¥500/month');
  });

  it('says "N months free" for whole months, else a percentage', () => {
    expect(yearlySavings(3.99, 39.9)).toBe('2 months free');
    expect(yearlySavings(4, 44)).toBe('1 month free');
    expect(yearlySavings(5, 50)).toBe('2 months free');
    expect(yearlySavings(3.99, 40.99)).toBe('Save 14%');
    expect(yearlySavings(3.99, 47.88)).toBeNull();
    expect(yearlySavings(3.99, 60)).toBeNull();
    expect(yearlySavings(null, 40)).toBeNull();
  });

  it('uses Stripe prices first, then the display labels', () => {
    expect(savingsFor(opts(399, 3990))).toBe('2 months free');
    expect(savingsFor(opts(399, 3990, 'usd'), '$100', '$1')).toBe('2 months free');
    const mixed: BillingOptions = { ...opts(399, 3990), yearly: { available: true, price: { amount: 3990, currency: 'eur', interval: 'year', intervalCount: 1 } } };
    expect(savingsFor(mixed)).toBeNull();
    expect(savingsFor({ ...opts(0, 0), monthly: { available: true, price: null }, yearly: { available: true, price: null } }, '$3.99/month', '$39.90/year')).toBe('2 months free');
    expect(amountFromLabel('€39,99 a year')).toBe(39.99);
  });
});

describe('family plan', () => {
  const usage = [
    { kind: 'ai', period: 'day' as const, used: 12, limit: 30 },
    { kind: 'site_search', period: 'month' as const, used: 4, limit: 15 },
    { kind: 'youtube_search', period: 'day' as const, used: 0, limit: 100 },
  ];
  const member: MyPlan = { plan: 'family', source: 'household', usage, family: { payer_name: 'Sam', is_payer: false, people: 4, max_people: 6 } };
  const billing = { subscription_status: 'active', cancel_at_period_end: false, current_period_end: '2027-01-05T00:00:00Z' };

  it('a member covered by the household sees the shared allowance, and no billing of their own', () => {
    // Their own (ended) subscription doesn't matter while the household covers them.
    const s = summarizePlan({ plan: null, limits: DEFAULT_LIMITS, usage: [], billing: { ...billing, subscription_status: 'canceled' }, now, myPlan: member });
    expect(s.plan).toBe('family');
    expect(s.coveredByHousehold).toBe(true);
    expect(s.family).toEqual({ payerName: 'Sam', isPayer: false, people: 4, maxPeople: 6 });
    expect(s.usage.map((u) => [u.kind, u.used, u.limit, u.period])).toEqual([
      ['ai', 12, 30, 'day'],
      ['site_search', 4, 15, 'month'],
      ['youtube_search', 0, 100, 'day'],
    ]);
    expect(s.paidUntil).toBeNull();
    expect(s.billingNote).toBeUndefined();
  });

  it('the payer sees their subscription and how many people it covers', () => {
    const payer: MyPlan = { ...member, source: 'own', family: { payer_name: 'Sam', is_payer: true, people: 1, max_people: 6 } };
    const s = summarizePlan({ plan: { plan: 'family', paid_until: '2027-01-06T00:00:00Z' }, limits: DEFAULT_LIMITS, usage: [], billing, now, myPlan: payer });
    expect(s).toMatchObject({ plan: 'family', coveredByHousehold: false, canManage: true, billingNote: 'Renews Jan 5.' });
    expect(s.family?.isPayer).toBe(true);
    expect(s.paidUntil?.toISOString()).toBe('2027-01-06T00:00:00.000Z');
  });

  it('my_plan decides over the rows: a free week from an invite is paid', () => {
    const invite: MyPlan = { plan: 'paid', source: 'invite', usage: [{ kind: 'ai', period: 'day', used: 1, limit: 15 }] };
    const s = summarizePlan({ plan: null, limits: DEFAULT_LIMITS, usage: [], billing: null, now, myPlan: invite });
    expect(s).toMatchObject({ plan: 'paid', onBonus: true, coveredByHousehold: false });
    expect(s.usage.find((u) => u.kind === 'ai')).toMatchObject({ used: 1, limit: 15 });
  });

  it('before 0014 (no my_plan, old limits), site searches are not shown', () => {
    const old = [
      { plan: 'free' as const, kind: 'ai', daily_limit: 20 },
      { plan: 'paid' as const, kind: 'ai', daily_limit: 200 },
      { plan: 'free' as const, kind: 'youtube_search', daily_limit: 5 },
      { plan: 'paid' as const, kind: 'youtube_search', daily_limit: 50 },
    ];
    const s = summarizePlan({ plan: null, limits: old, usage: [{ kind: 'ai', used: 2 }], billing: null, now, myPlan: null });
    expect(s.usage.map((u) => [u.kind, u.limit, u.period])).toEqual([
      ['ai', 20, 'day'],
      ['youtube_search', 5, 'day'],
    ]);
    expect(paidPerks(old)).toEqual(['200 AI requests a day (free: 20)', '50 YouTube searches a day (free: 5)']);
  });

  it('lists what each plan adds', () => {
    expect(paidPerks(DEFAULT_LIMITS)).toEqual([
      '15 AI requests a day (free: 3)',
      '10 recipe-site searches a month (free: 2)',
      '50 YouTube searches a day (free: 5)',
    ]);
    expect(paidPerks(DEFAULT_LIMITS, 'family')).toEqual([
      '30 AI requests a day, shared (free: 3 each)',
      '15 recipe-site searches a month, shared (free: 2 each)',
      '100 YouTube searches a day, shared (free: 5 each)',
    ]);
  });

  it('button words and prices for the Family plan', () => {
    expect(upgradeLabel(0, 'monthly', 'family')).toBe('Get the Family plan');
    expect(upgradeLabel(0, 'yearly', 'family')).toBe('Get the Family plan (yearly)');
    expect(upgradeLabel(7, 'monthly', 'family')).toBe('Start 7-day free trial');
    const price = (amount: number, interval: 'month' | 'year') => ({ amount, currency: 'usd', interval, intervalCount: 1 });
    const opts: BillingOptions = {
      monthly: { available: true, price: price(399, 'month') },
      yearly: { available: true, price: price(3990, 'year') },
      family: { monthly: { available: true, price: price(699, 'month') }, yearly: { available: true, price: price(6990, 'year') } },
      trialDays: 0,
    };
    expect(pricesFor(opts, 'family')?.monthly.price?.amount).toBe(699);
    expect(pricesFor(opts, 'individual')?.monthly.price?.amount).toBe(399);
    expect(savingsFor(pricesFor(opts, 'family'))).toBe('2 months free');
    // An older server sends no Family prices.
    expect(pricesFor({ ...opts, family: undefined }, 'family')).toBeUndefined();
  });
});
