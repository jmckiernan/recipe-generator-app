// src/domain/plan.ts: the Plan screen's numbers.

import {
  amountFromLabel,
  type BillingOptions,
  checkoutReturnMessage,
  DEFAULT_LIMITS,
  effectivePlan,
  formatPrice,
  paidPerks,
  priceLabel,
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
      { kind: 'ai', label: 'AI requests', used: 7, limit: 20, paidLimit: 200 },
      { kind: 'youtube_search', label: 'YouTube searches', used: 0, limit: 5, paidLimit: 50 },
    ]);
    expect(s.canManage).toBe(false);
  });

  it('uses the limits from Supabase when they changed', () => {
    const limits = DEFAULT_LIMITS.map((l) => (l.plan === 'free' && l.kind === 'ai' ? { ...l, daily_limit: 10 } : l));
    expect(summarizePlan({ plan: null, limits, usage: [], billing: null, now }).usage[0].limit).toBe(10);
    expect(paidPerks(limits)[0]).toBe('200 AI requests a day (free: 10)');
  });

  it('says when a subscription renews, ends, or needs a new card', () => {
    const plan = { plan: 'paid' as const, paid_until: '2027-01-06T00:00:00Z' };
    const billing = { subscription_status: 'active', cancel_at_period_end: false, current_period_end: '2027-01-05T00:00:00Z' };
    const active = summarizePlan({ plan, limits: [], usage: [], billing, now });
    expect(active).toMatchObject({ plan: 'paid', canManage: true, billingNote: 'Renews Jan 5.' });
    expect(active.usage[0].limit).toBe(200);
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
    expect(s.usage[0].limit).toBe(200);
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
