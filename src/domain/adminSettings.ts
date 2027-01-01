// Settings the admin changes under Admin, as the app reads and checks them before
// saving. They live in Supabase app_settings (migrations 0005 and 0016); the server
// reads the same rows (server/settings.ts keeps the same keys, defaults and reading;
// __tests__/adminControls.test.ts checks that the two agree).
//
// Only the server acts on these: the app never decides who gets a trial, an invite
// reward or an AI request. Anything missing or out of range keeps its default.

import type { FeatureId } from './features';

/** The app_settings key of each setting (paid features, feature switches and the AI offer are in appSettings.ts). */
export const ADMIN_SETTING_KEYS = {
  trialDays: 'trial_days',
  referral: 'referral_rules',
  aiPause: 'ai_pause',
  aiDailyBudgetUsd: 'ai_daily_budget_usd',
  billing: 'billing_options',
  aiModels: 'ai_models',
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
export const DEFAULT_PAUSE_MESSAGE = 'AI features are taking a short break. Everything else in Already Dinner still works. Try again a little later.';
/** Same words as the server's DEFAULT_MAINTENANCE_MESSAGE. */
export const DEFAULT_MAINTENANCE_MESSAGE =
  'Already Dinner’s online features are taking a short break for maintenance. Your food, recipes and plans on this phone still work. Try again a little later.';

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

// ---------- The AI model for each feature (Admin → AI) ----------

/** Which group of the server's defaults (AI_MODEL_RECIPES / AI_MODEL_READING) each AI feature follows. */
export type AiTask = 'recipes' | 'reading';
export type AiFeatureId = Exclude<FeatureId, 'youtube_search' | 'spending' | 'eating_out'>;
export const AI_FEATURE_TASK: Record<AiFeatureId, AiTask> = {
  ai_ideas: 'recipes',
  ai_recipe: 'recipes',
  ai_high_protein: 'recipes',
  site_search: 'recipes',
  receipt_scan: 'reading',
  food_photo: 'reading',
  item_reader: 'reading',
  video_recipe: 'reading',
};
export const AI_FEATURE_IDS = Object.keys(AI_FEATURE_TASK) as AiFeatureId[];

export type Effort = 'low' | 'medium' | 'high';
export const AI_EFFORTS: readonly Effort[] = ['low', 'medium', 'high'];

/** The models the admin can pick, with list prices in US dollars per million tokens (in / out). */
export const AI_MODEL_CHOICES = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'] as const;
export type AiModelChoice = (typeof AI_MODEL_CHOICES)[number];
export const AI_MODEL_INFO: Record<AiModelChoice, { name: string; input: number; output: number }> = {
  'claude-haiku-5-5': { name: 'Haiku 5.5', input: 0.1, output: 0.5 },
  'claude-sonnet-5-5': { name: 'Sonnet 5.5', input: 2, output: 10 },
  'claude-opus-5-5': { name: 'Opus 5.5', input: 4, output: 20 },
};

export interface ModelPick {
  model?: AiModelChoice;
  effort?: Effort;
}
/** Only the features with a choice; the rest follow the server's defaults. */
export type AiModelSettings = Partial<Record<AiFeatureId, ModelPick>>;

export function parseAiModels(v: unknown): AiModelSettings {
  const out: AiModelSettings = {};
  const o = obj(v);
  if (!o) return out;
  for (const id of AI_FEATURE_IDS) {
    const c = obj(o[id]);
    if (!c) continue;
    const pick: ModelPick = {};
    if (typeof c.model === 'string' && (AI_MODEL_CHOICES as readonly string[]).includes(c.model)) pick.model = c.model as AiModelChoice;
    if (typeof c.effort === 'string' && (AI_EFFORTS as readonly string[]).includes(c.effort)) pick.effort = c.effort as Effort;
    if (pick.model || pick.effort) out[id] = pick;
  }
  return out;
}

/** The usual effort for a model: medium for recipes on Haiku, otherwise low (server/aiModels.ts). */
export const defaultEffort = (task: AiTask, model: string): Effort => (task === 'recipes' && model.startsWith('claude-haiku') ? 'medium' : 'low');

/** The model and effort the server would use, as the server works it out (server/aiModels.ts). */
export function effectiveModel(
  task: AiTask,
  pick: ModelPick | undefined,
  serverDefault: { model: string; effort: string } | undefined,
): { model: string; effort: string } | undefined {
  if (!pick?.model && !pick?.effort) return serverDefault;
  const model = pick.model ?? serverDefault?.model;
  if (!model) return undefined;
  // A picked model without an effort: the usual one for that model (the server ignores AI_EFFORT_* then).
  const byModel = defaultEffort(task, model);
  const effort = pick.effort ?? (pick.model ? byModel : (serverDefault?.effort ?? byModel));
  return { model, effort };
}

/** "Haiku 5.5" for a model the admin can pick, else the id as it is. */
export const modelName = (id: string) => (AI_MODEL_INFO as Record<string, { name: string } | undefined>)[id]?.name ?? id;

// ---------- All of them ----------

export interface AdminSettings {
  trialDays: number | null;
  referral: ReferralSettings;
  aiPause: AiPause;
  aiDailyBudgetUsd: number;
  billing: BillingSettings;
  aiModels: AiModelSettings;
}

export function parseAdminSettings(rows: { key?: unknown; value?: unknown }[]): AdminSettings {
  const get = (key: string) => rows.find((r) => r.key === key)?.value;
  return {
    trialDays: parseTrialDaysSetting(get(ADMIN_SETTING_KEYS.trialDays)),
    referral: parseReferralSettings(get(ADMIN_SETTING_KEYS.referral)),
    aiPause: parseAiPause(get(ADMIN_SETTING_KEYS.aiPause)),
    aiDailyBudgetUsd: parseAiBudget(get(ADMIN_SETTING_KEYS.aiDailyBudgetUsd)),
    billing: parseBillingSettings(get(ADMIN_SETTING_KEYS.billing)),
    aiModels: parseAiModels(get(ADMIN_SETTING_KEYS.aiModels)),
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
