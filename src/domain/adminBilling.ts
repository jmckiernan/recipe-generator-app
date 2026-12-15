// Admin → Revenue and Admin → Billing: the shapes the server sends
// (server/adminBilling.ts; the app can't import server code, so they're repeated
// here) and plain-English wording for them. Pure, so it's tested without Stripe.
// The Admin screens stay in English, so nothing here is translated.

import type { PriceInfo } from './plan';

export interface Metric<T> {
  value: T | null;
  note?: string;
}

export type StripeMode = 'test' | 'live' | 'unknown';
export type PlanPeriod = 'monthly' | 'yearly' | 'other';

/** Amounts by currency (lower case), in the currency's smallest unit, e.g. cents. */
export type Money = Record<string, number>;

export interface RevenueNumbers {
  mrr: Money;
  paying: number;
  trialing: number;
  pastDue: number;
  unpaid: number;
  cancelling: number;
  plans: Record<PlanPeriod, number>;
  /** Of those, on the Family plan; missing from a server older than this app. */
  family?: number;
  last30: { started: number; trialsStarted: number; ended: number };
  churn: { payingAtStart: number; left: number };
  trials90: { ended: number; paid: number; didNotPay: number; waiting: number };
}

export interface Collected {
  byMonth: { month: string; amount: Money }[];
  last30: Money;
  refunded30: Money;
}

export interface FailedPayment {
  invoiceId: string;
  customerId: string | null;
  userId: string | null;
  email: string | null;
  name: string | null;
  amount: number;
  currency: string;
  attempts: number;
  nextTry: string | null;
  billedAt: string;
  subscriptionStatus: string | null;
  link: string;
}

export interface Cancelling {
  subscriptionId: string;
  customerId: string | null;
  userId: string | null;
  email: string | null;
  endsAt: string | null;
  period: PlanPeriod;
  link: string;
}

export interface Revenue {
  generatedAt: string;
  cacheSeconds: number;
  mode: StripeMode | null;
  numbers: Metric<RevenueNumbers>;
  collected: Metric<Collected>;
  failed: Metric<FailedPayment[]>;
  cancelling: Metric<Cancelling[]>;
  truncated: boolean;
}

export interface PriceCheck {
  id: string | null;
  price: PriceInfo | null;
  active: boolean | null;
  note?: string;
}

export interface StripeSetup {
  secretKey: { set: boolean; mode: StripeMode | null };
  webhookSecret: boolean;
  monthlyPrice: PriceCheck;
  yearlyPrice: PriceCheck;
  /** Missing from a server older than this app (= not set). */
  familyPrice?: PriceCheck;
  familyYearlyPrice?: PriceCheck;
  trialEnvDays: number;
  webhookUrl: string | null;
  webhook: Metric<{ url: string; enabled: boolean; missingEvents: string[] } | null>;
}

export interface PromoCodeRow {
  id: string;
  code: string;
  active: boolean;
  percentOff: number | null;
  amountOff: number | null;
  currency: string | null;
  duration: string;
  months: number | null;
  redeemed: number;
  maxRedemptions: number | null;
  expiresAt: string | null;
  firstTimeOnly: boolean;
  created: string;
  couponId: string | null;
  couponValid: boolean | null;
  link: string;
}

export interface BillingSetup {
  mode: StripeMode | null;
  setup: StripeSetup;
  promoCodes: Metric<PromoCodeRow[]>;
}

export interface PaymentRow {
  id: string;
  at: string;
  amount: number;
  currency: string;
  status: string;
  refunded: number;
  failure: string | null;
  receiptUrl: string | null;
  link: string;
}

export interface UserPayments {
  mode: StripeMode | null;
  customerId: string | null;
  customerLink: string | null;
  payments: PaymentRow[];
}

// ---------- Money in words ----------

const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);
const major = (minor: number, currency: string) => (ZERO_DECIMAL.has(currency.toLowerCase()) ? minor : minor / 100);

/** An amount as people type it (5, 4.99) in the currency's smallest unit (500, 499; yen stays 500). */
export const toMinor = (amount: number, currency: string) => (ZERO_DECIMAL.has(currency.toLowerCase()) ? Math.round(amount) : Math.round(amount * 100));

/** "$12.34", "¥500"; `compact` gives "$12.3K" from ten thousand up (for big tiles). */
export function formatMinor(minor: number, currency: string, compact = false): string {
  const amount = major(minor, currency);
  const code = currency.toUpperCase();
  try {
    if (compact && Math.abs(amount) >= 10_000) {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: code, notation: 'compact', maximumFractionDigits: 1 }).format(amount);
    }
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).format(amount);
  } catch {
    return `${amount.toFixed(ZERO_DECIMAL.has(currency.toLowerCase()) ? 0 : 2)} ${code}`;
  }
}

/** Every currency, biggest first: "$120.00 + €15.00". Nothing = "$0.00" (in `fallback`'s currency). */
export function formatMoney(m: Money | null | undefined, compact = false, fallback = 'usd'): string {
  const parts = Object.entries(m ?? {})
    .filter(([, a]) => a !== 0)
    .sort((a, b) => b[1] - a[1]);
  if (!parts.length) return formatMinor(0, fallback);
  return parts.map(([c, a]) => formatMinor(a, c, compact)).join(' + ');
}

/** Each currency × n (e.g. monthly revenue × 12 for a year). */
export const scaleMoney = (m: Money, n: number): Money => Object.fromEntries(Object.entries(m).map(([c, a]) => [c, Math.round(a * n)]));

/** The currency with the most money in it (to draw bars in one currency). */
export function mainCurrency(ms: Money[]): string | null {
  const totals = new Map<string, number>();
  for (const m of ms) for (const [c, a] of Object.entries(m)) totals.set(c, (totals.get(c) ?? 0) + a);
  let best: string | null = null;
  for (const [c, a] of totals) if (best === null || a > (totals.get(best) ?? 0)) best = c;
  return best;
}

/** "12%" (whole percent), or null when there's nothing to divide by. */
export function percent(part: number, whole: number): string | null {
  if (!(whole > 0)) return null;
  return `${Math.round((part / whole) * 100)}%`;
}

/** "2026-12" → "Dec 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "Jan 5, 2027" (UTC), or "—". */
export function shortDay(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

// ---------- Revenue in words ----------

export function churnLine(c: RevenueNumbers['churn']): string {
  if (!c.payingAtStart) return 'Nobody was paying 30 days ago, so there’s no churn to show yet.';
  return `Of the ${c.payingAtStart} subscription${c.payingAtStart === 1 ? '' : 's'} paying 30 days ago, ${c.left} ${c.left === 1 ? 'has' : 'have'} ended since (${percent(c.left, c.payingAtStart)}).`;
}

export function trialLine(t: RevenueNumbers['trials90']): string {
  if (!t.ended) return 'No free trials ended in the last 90 days.';
  const decided = t.paid + t.didNotPay;
  const rate = percent(t.paid, decided);
  const waiting = t.waiting ? ` ${t.waiting} more ${t.waiting === 1 ? 'is' : 'are'} still sorting out a payment.` : '';
  return `${t.ended} free trial${t.ended === 1 ? '' : 's'} ended in the last 90 days: ${t.paid} started paying, ${t.didNotPay} didn’t${rate ? ` (${rate} became paying)` : ''}.${waiting}`;
}

export const STATUS_WORDS: Record<string, string> = {
  active: 'active',
  trialing: 'on a free trial',
  past_due: 'payment failed, retrying',
  unpaid: 'unpaid (retries over)',
  canceled: 'cancelled',
  incomplete: 'first payment incomplete',
  incomplete_expired: 'never started',
  paused: 'paused',
};

/** A failed payment in one line (who is shown beside it). */
export function failedLine(f: FailedPayment): string {
  const tries = `${f.attempts} failed ${f.attempts === 1 ? 'try' : 'tries'}`;
  const next = f.nextTry ? `next try ${shortDay(f.nextTry)}` : 'no more tries planned';
  const status = f.subscriptionStatus ? ` · subscription ${STATUS_WORDS[f.subscriptionStatus] ?? f.subscriptionStatus}` : '';
  return `${formatMinor(f.amount, f.currency)} owed since ${shortDay(f.billedAt)} · ${tries} · ${next}${status}`;
}

// ---------- Promotion codes in words ----------

/** "20% off for 3 months", "$5.00 off the first payment", "10% off every payment". */
export function promoOffer(p: Pick<PromoCodeRow, 'percentOff' | 'amountOff' | 'currency' | 'duration' | 'months'>): string {
  const off = p.percentOff !== null ? `${p.percentOff}% off` : p.amountOff !== null && p.currency ? `${formatMinor(p.amountOff, p.currency)} off` : 'A discount';
  if (p.duration === 'once') return `${off} the first payment`;
  if (p.duration === 'forever') return `${off} every payment`;
  if (p.duration === 'repeating') return `${off} for ${p.months ?? '?'} month${p.months === 1 ? '' : 's'}`;
  return off;
}

/** Uses, expiry and limits: "2 of 100 used · ends Jan 5, 2027 · first-time customers only". */
export function promoLimits(p: PromoCodeRow, now: number): string {
  const parts = [p.maxRedemptions ? `${p.redeemed} of ${p.maxRedemptions} used` : `${p.redeemed} used`];
  if (p.expiresAt) parts.push(`${Date.parse(p.expiresAt) <= now ? 'ended' : 'ends'} ${shortDay(p.expiresAt)}`);
  if (p.firstTimeOnly) parts.push('first-time customers only');
  if (p.couponValid === false) parts.push('its discount can’t be used any more');
  return parts.join(' · ');
}

/** What the new-code form holds, as typed. */
export interface PromoForm {
  code: string;
  kind: 'percent' | 'amount';
  value: string;
  duration: 'once' | 'repeating' | 'forever';
  months: string;
  maxUses: string;
  expiresInDays: string;
  firstTimeOnly: boolean;
}

export const EMPTY_PROMO_FORM: PromoForm = { code: '', kind: 'percent', value: '', duration: 'once', months: '3', maxUses: '', expiresInDays: '', firstTimeOnly: false };

const num = (s: string) => {
  const t = s.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
};
const optionalWhole = (s: string): number | null | undefined => {
  const t = s.trim();
  if (!t) return null;
  return /^\d+$/.test(t) ? Number(t) : undefined;
};

/**
 * The request for a new code, or what's wrong with the form. The server checks
 * everything again (server/adminBilling.ts parsePromoInput); this catches typos early.
 */
export function promoRequest(f: PromoForm): { ok: true; body: Record<string, unknown> } | { ok: false; error: string } {
  const code = f.code.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,40}$/.test(code)) return { ok: false, error: 'The code needs 3 to 40 letters, digits or dashes (no spaces).' };
  const value = num(f.value);
  if (Number.isNaN(value) || value <= 0) return { ok: false, error: f.kind === 'percent' ? 'Type the percent off, e.g. 20.' : 'Type the amount off, e.g. 5 or 4.99.' };
  if (f.kind === 'percent' && value > 100) return { ok: false, error: 'Percent off can’t be more than 100.' };
  const months = f.duration === 'repeating' ? optionalWhole(f.months) : null;
  if (f.duration === 'repeating' && !(months && months >= 1 && months <= 36)) return { ok: false, error: 'Months: a whole number from 1 to 36.' };
  const maxRedemptions = optionalWhole(f.maxUses);
  if (maxRedemptions === undefined || maxRedemptions === 0) return { ok: false, error: 'Uses: a whole number, or leave it empty for no limit.' };
  const expiresInDays = optionalWhole(f.expiresInDays);
  if (expiresInDays === undefined || expiresInDays === 0) return { ok: false, error: 'Expires: a whole number of days, or leave it empty for never.' };
  return {
    ok: true,
    body: {
      op: 'create',
      code,
      ...(f.kind === 'percent' ? { percentOff: value } : { amountOff: value }),
      duration: f.duration,
      ...(f.duration === 'repeating' ? { months } : {}),
      maxRedemptions,
      expiresInDays,
      firstTimeOnly: f.firstTimeOnly,
    },
  };
}
