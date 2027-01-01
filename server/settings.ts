// App-wide settings the admin changes in the app, as the server reads them: the
// rows of Supabase app_settings (migrations 0005 and 0016). The app keeps the same
// keys, defaults and reading in src/domain/adminSettings.ts (and src/domain/features.ts);
// __tests__/adminControls.test.ts checks that the two agree. The server can't import
// app code.
//
// Everything is read defensively: a missing row, a wrong type or a number out of
// range keeps its default, so a bad save can't break the server. If the table
// can't be read at all, the defaults apply (AI on, every feature on, the server's
// AI models, no cap, the built-in invite rules, the STRIPE_TRIAL_DAYS trial,
// monthly and yearly offered, no promotion codes, 3 days' grace) and the server
// tries again soon.

import {
  DEFAULT_FEATURE_ACCESS,
  DEFAULT_FEATURE_SWITCHES,
  FEATURE_SETTING_KEY,
  type FeatureAccess,
  type FeatureId,
  type FeatureSwitches,
  parseFeatureAccess,
  parseFeatureSwitches,
  SWITCH_SETTING_KEY,
} from './features.js';
import type { AiTask, Effort, ModelOverride } from './aiModels.js';
import { REFERRAL_RULES } from './referral.js';
import { DEFAULT_SITE_SEARCH_ENGINE, parseSiteSearchEngine, SITE_SEARCH_ENGINE_KEY, type SiteSearchEngine } from './siteSearch.js';
import { supabaseHeaders } from './supabaseKey.js';

/** The app_settings key of each setting. */
export const SETTING_KEYS = {
  paidFeatures: FEATURE_SETTING_KEY,
  featureSwitches: SWITCH_SETTING_KEY,
  aiModels: 'ai_models',
  trialDays: 'trial_days',
  referral: 'referral_rules',
  aiPause: 'ai_pause',
  aiDailyBudgetUsd: 'ai_daily_budget_usd',
  billing: 'billing_options',
  siteSearchEngine: SITE_SEARCH_ENGINE_KEY,
} as const;

interface Range {
  min: number;
  max: number;
}

const wholeIn = (v: unknown, r: Range): v is number => typeof v === 'number' && Number.isInteger(v) && v >= r.min && v <= r.max;
const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

// ---------- Free trial (Admin → Plans & limits) ----------

/** Stripe allows trials of up to 730 days; 0 = no trial. */
export const TRIAL_DAYS_RANGE: Range = { min: 0, max: 730 };

/** The admin's trial length in days, or null when none is saved (then STRIPE_TRIAL_DAYS decides). */
export function parseTrialDaysSetting(v: unknown): number | null {
  return wholeIn(v, TRIAL_DAYS_RANGE) ? v : null;
}

// ---------- Invites (Admin → Invites) ----------

export interface ReferralSettings {
  /** Off: the invite card is hidden and new invites wait until it's back on. */
  enabled: boolean;
  bonusDays: number;
  maxAccountAgeDays: number;
  maxRewardsPerYear: number;
}

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = { enabled: true, ...REFERRAL_RULES };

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

// ---------- Pausing AI (Admin → AI & costs) ----------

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

/** What people see while AI is paused and no message is set. language.ts has it in Spanish. */
export const DEFAULT_PAUSE_MESSAGE = 'AI features are taking a short break. Everything else in Already Dinner still works. Try again a little later.';
/** The same when every online feature is paused. language.ts has it in Spanish. */
export const DEFAULT_MAINTENANCE_MESSAGE =
  'Already Dinner’s online features are taking a short break for maintenance. Your food, recipes and plans on this phone still work. Try again a little later.';

const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, AI_PAUSE_MESSAGE_MAX) : '');

export function parseAiPause(v: unknown): AiPause {
  const o = obj(v);
  if (!o) return { ...DEFAULT_AI_PAUSE };
  return { paused: o.paused === true, scope: o.scope === 'all' ? 'all' : 'ai', message: text(o.message), messageEs: text(o.messageEs) };
}

/** The pause message for this request's language. */
export function pauseMessage(p: AiPause, lang: 'en' | 'es'): string {
  if (lang === 'es' && p.messageEs) return p.messageEs;
  return p.message || (p.scope === 'all' ? DEFAULT_MAINTENANCE_MESSAGE : DEFAULT_PAUSE_MESSAGE);
}

// ---------- Daily AI spending cap (Admin → AI & costs) ----------

/** Whole US dollars a day for everyone's AI requests together; 0 = no cap. */
export const AI_BUDGET_RANGE: Range = { min: 0, max: 100_000 };

export function parseAiBudget(v: unknown): number {
  return wholeIn(v, AI_BUDGET_RANGE) ? v : 0;
}

/** What people see once today's cap is used up. language.ts has it in Spanish. */
export const AI_BUDGET_MESSAGE = "AI features have reached today's limit for the whole app. They start again at midnight UTC; everything else still works.";

// ---------- Selling the paid plan (Admin → Billing) ----------

export type OfferedPeriod = 'monthly' | 'yearly';

export interface BillingSettings {
  /** Offer the monthly plan. */
  monthly: boolean;
  /** Offer the yearly plan (only possible when STRIPE_PRICE_ID_YEARLY is set). */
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

// ---------- The AI model for each feature (Admin → AI) ----------

/** The features that call Claude, and which group of server defaults each follows (server/aiModels.ts). */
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

/** The models the admin can pick. Each one must be in MODEL_PRICES (server/aiCost.ts), so every request is priced. */
export const AI_MODEL_CHOICES = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'] as const;
export const AI_EFFORTS: readonly Effort[] = ['low', 'medium', 'high'];

/** Only the features with a choice; a missing feature (or part) follows the server's default. */
export type AiModelSettings = Partial<Record<AiFeatureId, ModelOverride>>;

export function parseAiModels(v: unknown): AiModelSettings {
  const out: AiModelSettings = {};
  const o = obj(v);
  if (!o) return out;
  for (const id of AI_FEATURE_IDS) {
    const c = obj(o[id]);
    if (!c) continue;
    const pick: ModelOverride = {};
    if (typeof c.model === 'string' && (AI_MODEL_CHOICES as readonly string[]).includes(c.model)) pick.model = c.model;
    if (typeof c.effort === 'string' && (AI_EFFORTS as readonly string[]).includes(c.effort)) pick.effort = c.effort as Effort;
    if (pick.model || pick.effort) out[id] = pick;
  }
  return out;
}

// ---------- All of them ----------

export interface ServerSettings {
  featureAccess: FeatureAccess;
  /** On, testers only, or off, per feature. */
  featureSwitches: FeatureSwitches;
  /** The admin's model and effort per AI feature. */
  aiModels: AiModelSettings;
  /** Null: not set in Admin, so STRIPE_TRIAL_DAYS decides. */
  trialDays: number | null;
  referral: ReferralSettings;
  aiPause: AiPause;
  aiDailyBudgetUsd: number;
  billing: BillingSettings;
  /** How "Find on your sites" searches: Claude's web search, or Brave Search (server/siteSearch.ts). */
  siteSearchEngine: SiteSearchEngine;
}

export const DEFAULT_SERVER_SETTINGS: ServerSettings = {
  featureAccess: DEFAULT_FEATURE_ACCESS,
  featureSwitches: DEFAULT_FEATURE_SWITCHES,
  aiModels: {},
  trialDays: null,
  referral: DEFAULT_REFERRAL_SETTINGS,
  aiPause: DEFAULT_AI_PAUSE,
  aiDailyBudgetUsd: 0,
  billing: DEFAULT_BILLING_SETTINGS,
  siteSearchEngine: DEFAULT_SITE_SEARCH_ENGINE,
};

export function parseServerSettings(rows: { key?: unknown; value?: unknown }[]): ServerSettings {
  const get = (key: string) => rows.find((r) => r.key === key)?.value;
  return {
    featureAccess: parseFeatureAccess(get(SETTING_KEYS.paidFeatures)),
    featureSwitches: parseFeatureSwitches(get(SETTING_KEYS.featureSwitches)),
    aiModels: parseAiModels(get(SETTING_KEYS.aiModels)),
    trialDays: parseTrialDaysSetting(get(SETTING_KEYS.trialDays)),
    referral: parseReferralSettings(get(SETTING_KEYS.referral)),
    aiPause: parseAiPause(get(SETTING_KEYS.aiPause)),
    aiDailyBudgetUsd: parseAiBudget(get(SETTING_KEYS.aiDailyBudgetUsd)),
    billing: parseBillingSettings(get(SETTING_KEYS.billing)),
    siteSearchEngine: parseSiteSearchEngine(get(SETTING_KEYS.siteSearchEngine)),
  };
}

// ---------- Reading them ----------

/** How long the server keeps the settings before reading them again. */
export const SETTINGS_TTL_MS = 60_000;
/** After a failed read: the defaults, and another try this soon. */
const RETRY_MS = 10_000;

const cache = new Map<string, { until: number; value: ServerSettings }>();

/**
 * Reads app_settings with the server's secret key, at most once a minute per
 * project (shared by every request this function instance serves).
 */
export function settingsReader(url: string, key: string, fetcher: typeof fetch = fetch): () => Promise<ServerSettings> {
  const base = url.replace(/\/$/, '');
  return async () => {
    const now = Date.now();
    const hit = cache.get(base);
    if (hit && hit.until > now) return hit.value;
    let value: ServerSettings;
    let ttl = SETTINGS_TTL_MS;
    try {
      const res = await fetcher(`${base}/rest/v1/app_settings?select=key,value`, {
        headers: supabaseHeaders(key),
        signal: AbortSignal.timeout(4_000),
      });
      if (!res.ok) throw new Error(`app_settings read ${res.status}`);
      const rows = (await res.json()) as unknown;
      value = parseServerSettings(Array.isArray(rows) ? rows : []);
    } catch (e) {
      console.error('app settings read failed; using the defaults', e);
      value = DEFAULT_SERVER_SETTINGS;
      ttl = RETRY_MS;
    }
    cache.set(base, { until: now + ttl, value });
    return value;
  };
}

/** Tests only. */
export const clearSettingsCache = () => cache.clear();
