// Which features need the paid plan. The admin picks Free or Paid for each one under
// Admin → Free and paid features; the choice is saved for everyone in Supabase
// app_settings ('paid_features', src/sync/appSettings.ts) and the server refuses a paid
// feature to someone on the free plan (server/features.ts keeps the same list; a test
// checks that the two agree). The app only shows the lock: it never decides who pays.
//
// Every feature here costs money each time it runs (Claude, or YouTube's search quota).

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
  | 'youtube_search';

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
];

/** Until the admin saves a choice: everything free except the AI high-protein rewrite. */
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
