// Settings the admin changes under Admin, as the app reads and checks them before
// saving. They live in Supabase app_settings (migrations 0005 and 0016); the server
// reads the same rows (server/settings.ts keeps the same keys, defaults and reading;
// __tests__/adminControls.test.ts checks that the two agree).
//
// Only the server acts on these: the app never decides who gets a trial, an invite
// reward or an AI request. Anything missing or out of range keeps its default.

/** The app_settings key of each setting (paid features and the AI offer are in appSettings.ts). */
export const ADMIN_SETTING_KEYS = {
  trialDays: 'trial_days',
  referral: 'referral_rules',
  aiPause: 'ai_pause',
  aiDailyBudgetUsd: 'ai_daily_budget_usd',
  billing: 'billing_options',
} as const;

export interface Range {
  min: number;
  max: number;
}

export const wholeIn = (v: unknown, r: Range): v is number => typeof v === 'number' && Number.isInteger(v) && v >= r.min && v <= r.max;
const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

// ---------- Free trial ----------

/** Stripe allows trials of up to 730 days; 0 = no trial. */
export const TRIAL_DAYS_RANGE: Range = { min: 0, max: 730 };

/** The saved trial length, or null when none is saved (then STRIPE_TRIAL_DAYS on Netlify decides). */
export function parseTrialDaysSetting(v: unknown): number | null {
  return wholeIn(v, TRIAL_DAYS_RANGE) ? v : null;
}

// ---------- Invites ----------

export interface ReferralSettings {
  enabled: boolean;
  /** Free paid-plan days each person gets. */
  bonusDays: number;
  /** The new friend's account must be at most this old. */
  maxAccountAgeDays: number;
  /** Rewarded invites per person in any 365 days (past this, the friend still gets theirs). */
  maxRewardsPerYear: number;
}

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = { enabled: true, bonusDays: 7, maxAccountAgeDays: 7, maxRewardsPerYear: 10 };

export const REFERRAL_RANGES: Record<'bonusDays' | 'maxAccountAgeDays' | 'maxRewardsPerYear', Range> = {
  bonusDays: { min: 1, max: 365 },
  maxAccountAgeDays: { min: 1, max: 365 },
  maxRewardsPerYear: { min: 0, max: 1000 },
};

export function parseReferralSettings(v: unknown): ReferralSettings {
  const out = { ...DEFAULT_REFERRAL_SETTINGS };
  const o = obj(v);
  if (!o) return out;
  if (typeof o.enabled === 'boolean') out.enabled = o.enabled;
  for (const k of ['bonusDays', 'maxAccountAgeDays', 'maxRewardsPerYear'] as const) {
    if (wholeIn(o[k], REFERRAL_RANGES[k])) out[k] = o[k];
  }
  return out;
}

// ---------- Pausing AI ----------

/** 'ai': the AI features. 'all': every feature that goes through the server's API (maintenance). */
export type PauseScope = 'ai' | 'all';

export interface AiPause {
  paused: boolean;
  /** What the pause stops. */
  scope: PauseScope;
  /** Shown to people while AI is paused; empty = the standard message. */
  message: string;
  /** The same in Spanish; empty = the English message (or the standard one in Spanish). */
  messageEs: string;
}

export const DEFAULT_AI_PAUSE: AiPause = { paused: false, scope: 'ai', message: '', messageEs: '' };
export const AI_PAUSE_MESSAGE_MAX = 300;
/** Same words as the server's DEFAULT_PAUSE_MESSAGE. */
export const DEFAULT_PAUSE_MESSAGE = 'AI features are taking a short break. Everything else in FridgeChef still works. Try again a little later.';
/** Same words as the server's DEFAULT_MAINTENANCE_MESSAGE. */
export const DEFAULT_MAINTENANCE_MESSAGE =
  'FridgeChef’s online features are taking a short break for maintenance. Your food, recipes and plans on this phone still work. Try again a little later.';

const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, AI_PAUSE_MESSAGE_MAX) : '');

export function parseAiPause(v: unknown): AiPause {
  const o = obj(v);
  if (!o) return { ...DEFAULT_AI_PAUSE };
  return { paused: o.paused === true, scope: o.scope === 'all' ? 'all' : 'ai', message: text(o.message), messageEs: text(o.messageEs) };
}

// ---------- Daily AI spending cap ----------

/** Whole US dollars a day for everyone's AI requests together; 0 = no cap. */
export const AI_BUDGET_RANGE: Range = { min: 0, max: 100_000 };

export function parseAiBudget(v: unknown): number {
  return wholeIn(v, AI_BUDGET_RANGE) ? v : 0;
}

/** How many AI requests a day a budget allows at `perRequestUsd` each (same rule as server/aiCost.ts). 0 = no cap. */
export function dailyRequestCap(budgetUsd: number, perRequestUsd: number): number {
  if (!(budgetUsd > 0) || !(perRequestUsd > 0)) return 0;
  return Math.max(1, Math.floor(budgetUsd / perRequestUsd + 1e-9));
}

// ---------- Selling the paid plan (Admin → Billing) ----------

export type OfferedPeriod = 'monthly' | 'yearly';

export interface BillingSettings {
  /** Offer the monthly plan. */
  monthly: boolean;
  /** Offer the yearly plan (only possible when STRIPE_PRICE_ID_YEARLY is set on Netlify). */
  yearly: boolean;
  /** Offer the Family plan (only possible when STRIPE_PRICE_ID_FAMILY is set). Its periods follow monthly / yearly. */
  family: boolean;
  /** Which plan the Plan screen picks first when both are offered. */
  preferred: OfferedPeriod;
  /** Let people type a promotion code on Stripe's checkout page. */
  promoCodes: boolean;
  /** Days people keep the paid plan after a renewal payment fails, while Stripe retries the card. */
  graceDays: number;
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = { monthly: true, yearly: true, family: true, preferred: 'monthly', promoCodes: false, graceDays: 3 };
export const GRACE_DAYS_RANGE: Range = { min: 0, max: 30 };

export function parseBillingSettings(v: unknown): BillingSettings {
  const out = { ...DEFAULT_BILLING_SETTINGS };
  const o = obj(v);
  if (!o) return out;
  for (const k of ['monthly', 'yearly', 'family', 'promoCodes'] as const) {
    if (typeof o[k] === 'boolean') out[k] = o[k];
  }
  if (o.preferred === 'monthly' || o.preferred === 'yearly') out.preferred = o.preferred;
  if (wholeIn(o.graceDays, GRACE_DAYS_RANGE)) out.graceDays = o.graceDays;
  return out;
}

/**
 * What the Plan screen will actually offer of one plan (the server's rule,
 * offeredPeriods in server/billing.ts): yearly needs its Stripe price; with
 * nothing else of that plan on offer, monthly stays on. `sold` false (the Family
 * plan switched off, or no Family price) offers neither.
 */
export function offeredPlans(
  s: BillingSettings,
  yearlyPriceSet: boolean,
  sold = true,
): { monthly: boolean; yearly: boolean; preferred: OfferedPeriod } {
  const yearly = sold && yearlyPriceSet && s.yearly;
  const monthly = sold && (s.monthly || !yearly);
  return { monthly, yearly, preferred: yearly && (s.preferred === 'yearly' || !monthly) ? 'yearly' : 'monthly' };
}

// ---------- All of them ----------

export interface AdminSettings {
  trialDays: number | null;
  referral: ReferralSettings;
  aiPause: AiPause;
  aiDailyBudgetUsd: number;
  billing: BillingSettings;
}

export function parseAdminSettings(rows: { key?: unknown; value?: unknown }[]): AdminSettings {
  const get = (key: string) => rows.find((r) => r.key === key)?.value;
  return {
    trialDays: parseTrialDaysSetting(get(ADMIN_SETTING_KEYS.trialDays)),
    referral: parseReferralSettings(get(ADMIN_SETTING_KEYS.referral)),
    aiPause: parseAiPause(get(ADMIN_SETTING_KEYS.aiPause)),
    aiDailyBudgetUsd: parseAiBudget(get(ADMIN_SETTING_KEYS.aiDailyBudgetUsd)),
    billing: parseBillingSettings(get(ADMIN_SETTING_KEYS.billing)),
  };
}

/** A typed number: a whole number in range, or why not. */
export function checkWhole(raw: string, r: Range): { ok: true; value: number } | { ok: false; error: string } {
  const t = raw.trim();
  if (!/^\d+$/.test(t)) return { ok: false, error: `Type a whole number from ${r.min} to ${r.max}.` };
  const n = Number(t);
  if (n < r.min || n > r.max) return { ok: false, error: `Pick a number from ${r.min} to ${r.max}.` };
  return { ok: true, value: n };
}
