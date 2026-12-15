// The Plan screen's numbers: which plan you're on, today's use against your
// limits, and what paid adds. Pure, so it's tested without Supabase.
// Rows come from user_plans, plan_limits and usage_daily (migration 0004) and
// billing_customers (0009).

import { localeTag, t, type TKey } from '../i18n';

export type PlanName = 'free' | 'paid';

export interface UserPlanRow {
  plan: PlanName;
  paid_until: string | null;
}

export interface PlanLimitRow {
  plan: PlanName;
  kind: string;
  daily_limit: number;
}

export interface UsageRow {
  kind: string;
  used: number;
}

export interface BillingRow {
  subscription_status: string | null;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
}

export interface UsageLine {
  kind: string;
  label: string;
  used: number;
  limit: number;
  /** The paid plan's limit for the same thing. */
  paidLimit: number;
}

export interface PlanSummary {
  plan: PlanName;
  /** When paid lapses, if it does. */
  paidUntil: Date | null;
  usage: UsageLine[];
  /** Has a Stripe customer, so the Customer Portal can open. */
  canManage: boolean;
  /** Short line about the subscription, e.g. "Renews Jan 5" or "Ends Jan 5". */
  billingNote?: string;
  /** In a Stripe free trial (still counts as paid). */
  trialing: boolean;
  /** A free week from an invite is running until then (referral_rewards, 0012); null if not. */
  bonusUntil: Date | null;
  /** Paid only because of that free week (user_plans alone says free). */
  onBonus: boolean;
  /** Paid time the admin gave is running until then (plan_grants, 0013); null if not. */
  giftUntil: Date | null;
  /** Paid because of that gift (user_plans alone says free). */
  onGift: boolean;
}

/** The kinds the server meters, in display order. Same numbers as the README table. */
export const KINDS: { kind: string; readonly label: string }[] = [
  {
    kind: 'ai',
    get label() {
      return t('account.plan.kinds.ai');
    },
  },
  {
    kind: 'youtube_search',
    get label() {
      return t('account.plan.kinds.youtube');
    },
  },
];

/** Shown before the limits load (or when Supabase isn't set up). */
export const DEFAULT_LIMITS: PlanLimitRow[] = [
  { plan: 'free', kind: 'youtube_search', daily_limit: 5 },
  { plan: 'paid', kind: 'youtube_search', daily_limit: 50 },
  { plan: 'free', kind: 'ai', daily_limit: 20 },
  { plan: 'paid', kind: 'ai', daily_limit: 200 },
];

/** Same rule as use_quota(): paid only while paid_until is unset or in the future. */
export function effectivePlan(row: UserPlanRow | null | undefined, now: Date): PlanName {
  if (row?.plan !== 'paid') return 'free';
  return !row.paid_until || Date.parse(row.paid_until) > now.getTime() ? 'paid' : 'free';
}

/** The date, if it's in the future. */
const running = (iso: string | null | undefined, now: Date): Date | null => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) && ms > now.getTime() ? new Date(ms) : null;
};

/**
 * Free or paid right now: user_plans says paid, paid time the admin gave is running
 * (plan_grants.paid_until), or a free week from an invite is (referral_rewards.bonus_until).
 * The same rule as use_quota() in migration 0013.
 */
export function currentPlan(
  row: UserPlanRow | null | undefined,
  bonusUntil: string | null | undefined,
  now: Date,
  giftUntil?: string | null,
): PlanName {
  if (effectivePlan(row, now) === 'paid') return 'paid';
  return running(giftUntil, now) || running(bonusUntil, now) ? 'paid' : 'free';
}

/** Today in UTC (usage resets at midnight UTC), as YYYY-MM-DD. */
export const utcDay = (now: Date): string => now.toISOString().slice(0, 10);

const shortDate = (d: Date) => d.toLocaleDateString(localeTag(), { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function summarizePlan(args: {
  plan: UserPlanRow | null;
  limits: PlanLimitRow[];
  usage: UsageRow[];
  billing: BillingRow | null;
  now: Date;
  /** referral_rewards.bonus_until; missing before migration 0012 (= no free week). */
  bonusUntil?: string | null;
  /** plan_grants.paid_until (paid time the admin gave); missing before migration 0013. */
  giftUntil?: string | null;
}): PlanSummary {
  // Paid = user_plans says paid, OR paid time the admin gave, OR a free week from an
  // invite is running (same rule as use_quota in 0013).
  const planned = effectivePlan(args.plan, args.now);
  const bonusUntil = running(args.bonusUntil, args.now);
  const giftUntil = running(args.giftUntil, args.now);
  const plan: PlanName = planned === 'paid' || bonusUntil || giftUntil ? 'paid' : 'free';
  const limits = args.limits.length ? args.limits : DEFAULT_LIMITS;
  const limitOf = (p: PlanName, kind: string) => limits.find((l) => l.plan === p && l.kind === kind)?.daily_limit ?? 0;
  const usage = KINDS.map(({ kind, label }) => ({
    kind,
    label,
    used: args.usage.filter((u) => u.kind === kind).reduce((n, u) => n + u.used, 0),
    limit: limitOf(plan, kind),
    paidLimit: limitOf('paid', kind),
  }));
  const paidUntil = plan === 'paid' && args.plan?.paid_until ? new Date(args.plan.paid_until) : null;

  let billingNote: string | undefined;
  const b = args.billing;
  const end = b?.current_period_end ? new Date(b.current_period_end) : null;
  const trialing = plan === 'paid' && b?.subscription_status === 'trialing';
  if (trialing && end && b?.cancel_at_period_end) billingNote = t('account.plan.note.trialCancelled', { date: shortDate(end) });
  else if (trialing && end) billingNote = t('account.plan.note.trialEnds', { date: shortDate(end) });
  else if (b?.subscription_status === 'past_due') billingNote = t('account.plan.note.pastDue');
  else if (plan === 'paid' && end && b?.cancel_at_period_end) billingNote = t('account.plan.note.cancelled', { date: shortDate(end) });
  else if (plan === 'paid' && end && (b?.subscription_status === 'active' || b?.subscription_status === 'trialing')) billingNote = t('account.plan.note.renews', { date: shortDate(end) });

  return {
    plan,
    paidUntil,
    usage,
    canManage: Boolean(b),
    billingNote,
    trialing,
    bonusUntil,
    onBonus: planned === 'free' && Boolean(bonusUntil),
    giftUntil,
    onGift: planned === 'free' && Boolean(giftUntil),
  };
}

/** What paid adds, from the limits, e.g. "200 AI requests a day (free: 20)". */
export function paidPerks(limits: PlanLimitRow[]): string[] {
  const rows = limits.length ? limits : DEFAULT_LIMITS;
  const get = (p: PlanName, kind: string) => rows.find((l) => l.plan === p && l.kind === kind)?.daily_limit ?? 0;
  return KINDS.map(({ kind, label }) => t('account.plan.perk', { paid: get('paid', kind), label, free: get('free', kind) }));
}

/** The message after coming back from Stripe Checkout (?checkout=success|cancelled). */
export function checkoutReturnMessage(param: string | string[] | undefined): { tone: 'ok' | 'info'; text: string } | undefined {
  const v = Array.isArray(param) ? param[0] : param;
  if (v === 'success') return { tone: 'ok', text: t('account.plan.checkoutSuccess') };
  if (v === 'cancelled') return { tone: 'info', text: t('account.plan.checkoutCancelled') };
  return undefined;
}

/** The configured price (EXPO_PUBLIC_PAID_PLAN_PRICE, e.g. "$3.99/month"), tidied. */
export function priceLabel(raw: string | undefined): string | undefined {
  const t = raw?.trim();
  return t ? t.slice(0, 40) : undefined;
}

// ---------- Monthly / yearly, and the free trial ----------

export type BillingPeriod = 'monthly' | 'yearly';

/** A Stripe price as the server reports it (amount in the minor unit, e.g. cents). */
export interface PriceInfo {
  amount: number;
  currency: string;
  interval: 'day' | 'week' | 'month' | 'year';
  intervalCount: number;
}

/** What POST /api/billing/options returns. */
export interface BillingOptions {
  monthly: { available: boolean; price: PriceInfo | null };
  yearly: { available: boolean; price: PriceInfo | null };
  /** Which plan to pick first (Admin → Billing); missing from older servers = monthly. */
  preferred?: BillingPeriod;
  /** The free trial this person gets at Checkout; 0 = none (or already had one). */
  trialDays: number;
}

/**
 * The plan the Upgrade card shows: the one tapped, else the server's pick, and only
 * one that's on offer. Until the server answers, monthly.
 */
export function chosenPeriod(opts: BillingOptions | undefined, tapped: BillingPeriod | null): BillingPeriod {
  const monthly = opts?.monthly.available !== false;
  const yearly = Boolean(opts?.yearly.available);
  const want = tapped ?? opts?.preferred ?? 'monthly';
  if (want === 'yearly' && yearly) return 'yearly';
  return monthly || !yearly ? 'monthly' : 'yearly';
}

const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);
const major = (p: PriceInfo) => (ZERO_DECIMAL.has(p.currency.toLowerCase()) ? p.amount : p.amount / 100);

function money(amount: number, currency: string): string {
  try {
    const whole = Number.isInteger(amount);
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase(), minimumFractionDigits: whole ? 0 : 2 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency.toUpperCase()}`;
  }
}

/** "$3.99/month", "$39.99/year", "$10 every 3 months". */
export function formatPrice(p: PriceInfo): string {
  const amt = money(major(p), p.currency);
  // Currency stays as formatted above; only the interval words are translated.
  const units = t(`account.plan.intervals.${p.interval}` as TKey, { count: p.intervalCount });
  return p.intervalCount > 1
    ? t('account.plan.priceEvery', { amount: amt, count: p.intervalCount, units })
    : t('account.plan.pricePer', { amount: amt, unit: units });
}

/** The price per month, in major units (for comparing). */
function perMonth(p: PriceInfo): number | null {
  const months = { day: 12 / 365, week: 12 / 52, month: 1, year: 12 }[p.interval] * p.intervalCount;
  return months > 0 ? major(p) / months : null;
}

/** A bare amount out of a display label like "$3.99/month" or "€39,99 a year". */
export function amountFromLabel(label: string | undefined): number | null {
  const m = label?.match(/(\d+(?:[.,]\d{1,2})?)/);
  return m ? Number(m[1].replace(',', '.')) : null;
}

/**
 * How much yearly saves over 12 monthly payments: "2 months free" when it's
 * (about) a whole number of months, else "Save 15%". Null if it saves nothing.
 * Takes per-month and per-year amounts in the same currency.
 */
export function yearlySavings(monthlyAmount: number | null, yearlyAmount: number | null): string | null {
  if (!monthlyAmount || !yearlyAmount || monthlyAmount <= 0 || yearlyAmount <= 0) return null;
  const saved = monthlyAmount * 12 - yearlyAmount;
  if (saved <= 0.005) return null;
  const months = saved / monthlyAmount;
  const whole = Math.round(months);
  if (whole >= 1 && Math.abs(months - whole) < 0.1) return t('account.plan.monthsFree', { count: whole });
  const pct = Math.floor((saved / (monthlyAmount * 12)) * 100);
  return pct >= 1 ? t('account.plan.savePct', { pct }) : null;
}

/** Savings from Stripe's prices, falling back to the display labels. */
export function savingsFor(opts: BillingOptions | undefined, monthlyLabel?: string, yearlyLabel?: string): string | null {
  const m = opts?.monthly.price;
  const y = opts?.yearly.price;
  if (m && y && m.currency.toLowerCase() === y.currency.toLowerCase()) {
    const pm = perMonth(m);
    const py = perMonth(y);
    return pm && py ? yearlySavings(pm, py * 12) : null;
  }
  return yearlySavings(amountFromLabel(monthlyLabel), amountFromLabel(yearlyLabel));
}

/** The Upgrade button's words. */
export function upgradeLabel(trialDays: number, period: BillingPeriod): string {
  if (trialDays > 0) return t('account.plan.startTrial', { days: trialDays });
  return period === 'yearly' ? t('account.plan.upgradeYearly') : t('account.plan.upgrade');

}
