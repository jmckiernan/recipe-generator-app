// Which features need the paid plan, and which are switched off or open to testers only.
// The admin picks Free or Paid for each one under Admin → Features; the
// choice is saved for everyone in Supabase app_settings ('paid_features',
// src/sync/appSettings.ts) and the server refuses a paid feature to someone on the free
// plan (server/features.ts keeps the same list; a test checks that the two agree). The
// app only shows the lock: it never decides who pays.
//
// Every feature here costs money each time it runs (Claude, or YouTube's search quota),
// apart from the Spending page (your receipts' totals and prices, worked out on the phone):
// a paid extra the admin can make free, and Eating out on it (meals out against groceries),
// free to start with and its own switch so the admin can make it paid. The server never
// sees those two, so only the app locks them.

import { t, type TKey } from '../i18n';

export type FeatureId =
  | 'ai_high_protein'
  | 'ai_ideas'
  | 'ai_recipe'
  | 'receipt_scan'
  | 'food_photo'
  | 'item_reader'
  | 'site_search'
  | 'video_recipe'
  | 'youtube_search'
  | 'spending'
  | 'eating_out';

export type Access = 'free' | 'paid';
export type FeatureAccess = Record<FeatureId, Access>;

/** In the order the admin screen lists them. */
export const FEATURE_IDS: FeatureId[] = [
  'ai_high_protein',
  'ai_ideas',
  'ai_recipe',
  'receipt_scan',
  'food_photo',
  'item_reader',
  'site_search',
  'video_recipe',
  'youtube_search',
  'spending',
  'eating_out',
];

/** Until the admin saves a choice: everything free except the AI high-protein rewrite and the Spending page (eating out on it is free). */
export const DEFAULT_FEATURE_ACCESS: FeatureAccess = {
  ai_high_protein: 'paid',
  ai_ideas: 'free',
  ai_recipe: 'free',
  receipt_scan: 'free',
  food_photo: 'free',
  item_reader: 'free',
  site_search: 'free',
  video_recipe: 'free',
  youtube_search: 'free',
  spending: 'paid',
  eating_out: 'free',
};

const isAccess = (v: unknown): v is Access => v === 'free' || v === 'paid';

/** The saved setting, read defensively: anything missing or unknown keeps its default. */
export function parseFeatureAccess(value: unknown): FeatureAccess {
  const out = { ...DEFAULT_FEATURE_ACCESS };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const id of FEATURE_IDS) {
    const v = (value as Record<string, unknown>)[id];
    if (isAccess(v)) out[id] = v;
  }
  return out;
}

/** The features that need the paid plan, in display order. */
export function paidFeatures(access: FeatureAccess): FeatureId[] {
  return FEATURE_IDS.filter((id) => access[id] === 'paid');
}

/** The feature's name in the app's language, e.g. "Receipt scanning". */
export function featureName(id: FeatureId): string {
  return t(`account.features.names.${id}` as TKey);
}

/**
 * Should the app show this feature as locked? Only when the admin made it paid and the
 * person is known to be on the free plan. While the plan is still loading (undefined),
 * it stays open and the server decides.
 */
export function featureLocked(access: FeatureAccess, id: FeatureId, plan: 'free' | 'paid' | 'family' | undefined): boolean {
  return access[id] === 'paid' && plan === 'free';
}

// ---------- On, testers only, or off ----------
//
// The admin can also switch a feature off for everyone, or open it to testers only
// (accounts marked as testers under Admin → People, and admins), whatever their plan.
// Saved in app_settings 'feature_switches'; server/features.ts reads the same row and
// refuses the feature. Someone can also be blocked from every one of these features.

export type Switch = 'on' | 'testers' | 'off';
export type FeatureSwitches = Record<FeatureId, Switch>;

export const DEFAULT_FEATURE_SWITCHES: FeatureSwitches = {
  ai_high_protein: 'on',
  ai_ideas: 'on',
  ai_recipe: 'on',
  receipt_scan: 'on',
  food_photo: 'on',
  item_reader: 'on',
  site_search: 'on',
  video_recipe: 'on',
  youtube_search: 'on',
  spending: 'on',
  eating_out: 'on',
};

const isSwitch = (v: unknown): v is Switch => v === 'on' || v === 'testers' || v === 'off';

/** The saved switches, read defensively: anything missing or unknown stays on. */
export function parseFeatureSwitches(value: unknown): FeatureSwitches {
  const out = { ...DEFAULT_FEATURE_SWITCHES };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const id of FEATURE_IDS) {
    const v = (value as Record<string, unknown>)[id];
    if (isSwitch(v)) out[id] = v;
  }
  return out;
}

/** Features that never call the AI: an account blocked from AI keeps them. */
export const NO_AI: FeatureId[] = ['spending', 'eating_out'];

/** The admin's switches on your own account (my_account_flags(), migration 0019). */
export interface AccountFlags {
  tester: boolean;
  aiBlocked: boolean;
}

/** Why a feature is shut for you: switched off, blocked on your account, testers only, or paid. */
export type FeatureBlock = 'off' | 'blocked' | 'testers' | 'paid';

/**
 * Why this feature is shut for you, or undefined when it's open. In the order the server
 * checks. A testers-only feature stays shut until you're known to be a tester; a paid one
 * stays open until you're known to be on the free plan.
 */
export function featureBlock(
  access: FeatureAccess,
  switches: FeatureSwitches,
  id: FeatureId,
  plan: 'free' | 'paid' | 'family' | undefined,
  flags: AccountFlags | undefined,
): FeatureBlock | undefined {
  if (switches[id] === 'off') return 'off';
  // Blocked from AI: the Spending page and Eating out use none.
  if (flags?.aiBlocked && !NO_AI.includes(id)) return 'blocked';
  if (switches[id] === 'testers') return flags?.tester ? undefined : 'testers';
  return featureLocked(access, id, plan) ? 'paid' : undefined;
}
