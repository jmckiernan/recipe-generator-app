// src/domain/plan.ts: the Plan screen's numbers.

import { checkoutReturnMessage, DEFAULT_LIMITS, effectivePlan, paidPerks, priceLabel, summarizePlan, utcDay } from '../src/domain/plan';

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
