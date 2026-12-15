// The Plan screen's numbers: which plan you're on, this period's use against
// your allowances, and what Individual and Family add. Pure, so it's tested
// without Supabase. Rows come from user_plans, plan_limits and usage_daily
// (migration 0004), billing_customers (0009), and my_plan() (0014), which also
// covers people whose household pays for Family.

import { getLanguage, localeTag, t, type TKey } from '../i18n';

/** paid = the Individual plan. family = the Family plan, one allowance shared by the household. */
export type PlanName = 'free' | 'paid' | 'family';
export type Tier = 'individual' | 'family';
export type Period = 'day' | 'month';

/** People one Family plan covers, the payer included (same as plan_status() in 0014). */
export const FAMILY_MAX_PEOPLE = 6;

export interface UserPlanRow {
  plan: PlanName;
  paid_until: string | null;
}

export interface PlanLimitRow {
  plan: PlanName;
  kind: string;
  /** The limit per period (the name is older than monthly limits). */
  daily_limit: number;
  /** Missing before migration 0014: per day. */
  period?: Period;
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

/** What my_plan() returns (0014_family_plan.sql). */
export interface MyPlan {
  plan: PlanName;
  /** own | household (someone in the household pays for Family) | gift (paid time from the admin) | invite (a free week) | none */
  source: 'own' | 'household' | 'gift' | 'invite' | 'none';
  usage: { kind: string; period: Period; used: number; limit: number }[];
  family?: { payer_name: string | null; is_payer: boolean; people: number; max_people: number };
}

export interface UsageLine {
  kind: string;
  label: string;
  used: number;
  limit: number;
  period: Period;
  /** The Individual plan's limit for the same thing. */
  paidLimit: number;
}

export interface FamilyInfo {
  /** The payer's name in the household, if they gave one. */
  payerName: string | null;
  isPayer: boolean;
  /** People covered now, the payer included. */
  people: number;
  maxPeople: number;
}

export interface PlanSummary {
  plan: PlanName;
  /** Someone else in the household pays for this person's Family plan. */
  coveredByHousehold: boolean;
  /** Set on a Family plan. */
  family?: FamilyInfo;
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
  /** Paid time the admin gave is running until then (plan_grants, 0016); null if not. */
  giftUntil: Date | null;
  /** Paid because of that gift (no subscription or Family plan of their own or their household's). */
  onGift: boolean;
}

/**
 * The kinds the server meters, in display order. Same numbers as the README
 * table. `label` heads a usage bar; `unit` goes inside a sentence.
 */
export const KINDS: { kind: string; readonly label: string; readonly unit: string }[] = [
  {
    kind: 'ai',
    get label() {
      return t('account.plan.kinds.ai');
    },
    get unit() {
      return t('account.plan.units.ai');
    },
  },
  {
    kind: 'site_search',
    get label() {
      return t('account.plan.kinds.site');
    },
    get unit() {
      return t('account.plan.units.site');
    },
  },
  {
    kind: 'youtube_search',
    get label() {
      return t('account.plan.kinds.youtube');
    },
    get unit() {
      return t('account.plan.units.youtube');
    },
  },
];

/** Shown before the limits load (or when Supabase isn't set up). Same as 0014_family_plan.sql. */
export const DEFAULT_LIMITS: PlanLimitRow[] = [
  { plan: 'free', kind: 'ai', daily_limit: 3, period: 'day' },
  { plan: 'paid', kind: 'ai', daily_limit: 15, period: 'day' },
  { plan: 'family', kind: 'ai', daily_limit: 30, period: 'day' },
  { plan: 'free', kind: 'site_search', daily_limit: 2, period: 'month' },
  { plan: 'paid', kind: 'site_search', daily_limit: 10, period: 'month' },
  { plan: 'family', kind: 'site_search', daily_limit: 15, period: 'month' },
  { plan: 'free', kind: 'youtube_search', daily_limit: 5, period: 'day' },
  { plan: 'paid', kind: 'youtube_search', daily_limit: 50, period: 'day' },
  { plan: 'family', kind: 'youtube_search', daily_limit: 100, period: 'day' },
];

/** Same rule as use_quota(): paid or family only while paid_until is unset or in the future. */
export function effectivePlan(row: UserPlanRow | null | undefined, now: Date): PlanName {
  if (row?.plan !== 'paid' && row?.plan !== 'family') return 'free';
  return !row.paid_until || Date.parse(row.paid_until) > now.getTime() ? row.plan : 'free';
}

/** Individual or Family: both are paid plans. */
export const isPaidPlan = (plan: PlanName) => plan !== 'free';

/** The date, if it's in the future. */
const running = (iso: string | null | undefined, now: Date): Date | null => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) && ms > now.getTime() ? new Date(ms) : null;
};

/**
 * Your plan right now from your own rows: user_plans says Individual or Family, paid time
 * the admin gave is running (plan_grants.paid_until), or a free week from an invite is
 * (referral_rewards.bonus_until). Only a fallback for when my_plan() (migration 0014)
 * can't be called: it can't see a household's Family plan.
 */
export function currentPlan(
  row: UserPlanRow | null | undefined,
  bonusUntil: string | null | undefined,
  now: Date,
  giftUntil?: string | null,
): PlanName {
  const own = effectivePlan(row, now);
  if (own !== 'free') return own;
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
  /** plan_grants.paid_until (paid time the admin gave); missing before migration 0016. */
  giftUntil?: string | null;
  /** my_plan(); null before migration 0014, when the rows above decide. */
  myPlan?: MyPlan | null;
}): PlanSummary {
  const my = args.myPlan ?? null;
  // Without my_plan(): paid = user_plans says paid, OR paid time the admin gave, OR a free
  // week from an invite is running (the order plan_status() in 0014 uses).
  const planned = effectivePlan(args.plan, args.now);
  const bonusUntil = running(args.bonusUntil, args.now);
  const giftUntil = running(args.giftUntil, args.now);
  const plan: PlanName = my ? my.plan : planned !== 'free' ? planned : giftUntil || bonusUntil ? 'paid' : 'free';
  const onGift = my ? my.source === 'gift' : planned === 'free' && Boolean(giftUntil);
  const onBonus = my ? my.source === 'invite' : planned === 'free' && Boolean(bonusUntil);
  const coveredByHousehold = my?.source === 'household';
  const limits = args.limits.length ? args.limits : DEFAULT_LIMITS;
  const rowOf = (p: PlanName, kind: string) => limits.find((l) => l.plan === p && l.kind === kind);
  const usage: UsageLine[] = KINDS.flatMap(({ kind, label }) => {
    const mine = my?.usage.find((u) => u.kind === kind);
    const row = rowOf(plan, kind);
    // A kind this plan has no allowance for (e.g. site searches before 0014) isn't shown.
    if (!mine && !row) return [];
    return [
      {
        kind,
        label,
        used: mine ? mine.used : args.usage.filter((u) => u.kind === kind).reduce((n, u) => n + u.used, 0),
        limit: mine ? mine.limit : (row?.daily_limit ?? 0),
        period: mine?.period ?? row?.period ?? 'day',
        paidLimit: rowOf('paid', kind)?.daily_limit ?? 0,
      },
    ];
  });
  // Only your own subscription has an end date to show.
  const paidUntil = isPaidPlan(plan) && !coveredByHousehold && args.plan?.paid_until ? new Date(args.plan.paid_until) : null;
  const f = my?.family;
  const family: FamilyInfo | undefined =
    plan === 'family'
      ? {
          payerName: f?.payer_name ?? null,
          isPayer: f ? f.is_payer : !coveredByHousehold,
          people: f?.people ?? 1,
          maxPeople: f?.max_people ?? FAMILY_MAX_PEOPLE,
        }
      : undefined;

  let billingNote: string | undefined;
  const b = args.billing;
  const end = b?.current_period_end ? new Date(b.current_period_end) : null;
  // Billing notes are about your own subscription, not one someone else in the household pays for.
  const own = isPaidPlan(plan) && !coveredByHousehold;
  const trialing = own && b?.subscription_status === 'trialing';
  if (trialing && end && b?.cancel_at_period_end) billingNote = t('account.plan.note.trialCancelled', { date: shortDate(end) });
  else if (trialing && end) billingNote = t('account.plan.note.trialEnds', { date: shortDate(end) });
  else if (b?.subscription_status === 'past_due') billingNote = t('account.plan.note.pastDue');
  else if (own && end && b?.cancel_at_period_end) billingNote = t('account.plan.note.cancelled', { date: shortDate(end) });
  else if (own && end && (b?.subscription_status === 'active' || b?.subscription_status === 'trialing')) billingNote = t('account.plan.note.renews', { date: shortDate(end) });

  return {
    plan,
    coveredByHousehold,
    family,
    paidUntil,
    usage,
    canManage: Boolean(b),
    billingNote,
    trialing,
    bonusUntil,
    onBonus,
    giftUntil,
    onGift,
  };
}

/**
 * What a plan adds, from the limits: "15 AI requests a day (free: 3)" for
 * Individual, "30 AI requests a day, shared (free: 3 each)" for Family.
 */
export function paidPerks(limits: PlanLimitRow[], tier: Tier = 'individual'): string[] {
  const rows = limits.length ? limits : DEFAULT_LIMITS;
  const plan: PlanName = tier === 'family' ? 'family' : 'paid';
  const get = (p: PlanName, kind: string) => rows.find((l) => l.plan === p && l.kind === kind);
  return KINDS.flatMap(({ kind, unit }) => {
    const row = get(plan, kind);
    if (!row) return [];
    const free = get('free', kind)?.daily_limit ?? 0;
    const month = (row.period ?? 'day') === 'month';
    const key: TKey =
      tier === 'family'
        ? month
          ? 'account.plan.perkSharedMonth'
          : 'account.plan.perkShared'
        : month
          ? 'account.plan.perkMonth'
          : 'account.plan.perk';
    return [t(key, { paid: row.daily_limit, label: unit, free })];
  });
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

export interface PlanPrices {
  monthly: { available: boolean; price: PriceInfo | null };
  yearly: { available: boolean; price: PriceInfo | null };
  /** Which period to pick first (Admin → Billing); missing from older servers = monthly. */
  preferred?: BillingPeriod;
}

/** What POST /api/billing/options returns. monthly/yearly are the Individual plan's. */
export interface BillingOptions extends PlanPrices {
  /** The Family plan's prices; missing from older servers (= no Family plan). */
  family?: PlanPrices;
  /** The free trial this person gets at Checkout; 0 = none (or already had one). */
  trialDays: number;
}

/** The prices for one plan. */
export function pricesFor(opts: BillingOptions | undefined, tier: Tier): PlanPrices | undefined {
  return tier === 'family' ? opts?.family : opts;
}

/**
 * The period the Upgrade card shows for one plan: the one tapped, else the server's
 * pick, and only one that's on offer. Until the server answers, monthly.
 */
export function chosenPeriod(prices: PlanPrices | undefined, tapped: BillingPeriod | null): BillingPeriod {
  const monthly = prices?.monthly.available !== false;
  const yearly = Boolean(prices?.yearly.available);
  const want = tapped ?? prices?.preferred ?? 'monthly';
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

/** Savings from Stripe's prices (for the plan given), falling back to the display labels. */
export function savingsFor(opts: PlanPrices | undefined, monthlyLabel?: string, yearlyLabel?: string): string | null {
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
export function upgradeLabel(trialDays: number, period: BillingPeriod, tier: Tier = 'individual'): string {
  if (trialDays > 0) return t('account.plan.startTrial', { days: trialDays });
  if (tier === 'family') return period === 'yearly' ? t('account.plan.getFamilyYearly') : t('account.plan.getFamily');
  return period === 'yearly' ? t('account.plan.upgradeYearly') : t('account.plan.upgrade');

}

/** Why the server refused a payment request (server/billing.ts BILLING_ERRORS). */
export const BILLING_ERRORS = [
  'choose_period',
  'choose_tier',
  'family_unavailable',
  'yearly_unavailable',
  'monthly_unavailable',
  'already_paid',
  'household_covers',
  'no_checkout_link',
  'no_subscription',
  'not_set_up',
  'sign_in',
  'failed',
] as const;

/**
 * What to show when the server refuses: its reason in the app's language, by code. A reason
 * this app doesn't know yet shows the server's own words in English, and in Spanish says
 * payments aren't available.
 */
export function refusalMessage(status: number, body: { error?: unknown; code?: unknown }): string {
  const code = BILLING_ERRORS.find((c) => c === body.code);
  if (code) return t(`account.billingErrors.${code}`);
  if (getLanguage() === 'en' && typeof body.error === 'string' && body.error) return body.error;
  return t('account.errors.paymentsUnavailable', { status });
}
