// Which features need the paid plan, on the server: the same list as the app's
// src/domain/features.ts (the server can't import app code; __tests__/features.test.ts
// checks that the two agree). The admin's choice is the 'paid_features' row of Supabase
// app_settings (supabase/migrations/0005_app_settings.sql), read in server/limits.ts.
//
// core.ts refuses a paid feature to someone on the free plan before any AI request is
// counted. Like the daily limits, this only applies where the server can tell who is
// paying (the hosted app with SUPABASE_SECRET_KEY); the local server has no limits.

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

export const FEATURE_SETTING_KEY = 'paid_features';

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

const field = (body: unknown, key: string): unknown =>
  body && typeof body === 'object' ? (body as Record<string, unknown>)[key] : undefined;

/**
 * The feature a request uses, if it's one the admin can make paid. A YouTube request
 * with no words (your creators' latest videos) isn't a search, just as it isn't counted.
 */
export function featureFor(route: string, body: unknown): FeatureId | undefined {
  switch (route) {
    case 'high-protein':
      return 'ai_high_protein';
    case 'recipes':
      return field(body, 'idea') ? 'ai_recipe' : 'ai_ideas';
    case 'receipt':
      return 'receipt_scan';
    case 'food-photo':
      return 'food_photo';
    case 'parse-items':
      return 'item_reader';
    case 'find-recipes':
      return 'site_search';
    case 'read-recipe-text':
      return 'video_recipe';
    case 'youtube-search': {
      const q = field(body, 'query');
      return typeof q === 'string' && q.trim() ? 'youtube_search' : undefined;
    }
    default:
      return undefined;
  }
}

/** Why a paid feature was refused. The app shows its own words with the feature's name; this is for older apps. */
export const PAID_ONLY_MESSAGE = 'This is part of the paid plan. See Taste & settings → Your plan.';
