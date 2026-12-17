// The owner dashboard's numbers, from GET /api/admin/stats (netlify/functions/admin.mts).
// The server checks who you are from your login token and that you're in app_admins;
// this only sends the token and reads the answer. Types mirror server/adminStats.ts.

import { getSupabase } from './supabase';
import type { FeatureCount } from '../domain/dessertStats';
import type { InterestKind } from '../domain/interest';

const AI_URL = process.env.EXPO_PUBLIC_AI_URL;

export interface Metric<T> {
  value: T | null;
  note?: string;
}

export interface DayStats {
  day: string;
  activeUsers: number;
  aiRequests: number;
  estAiCostUsd: number;
}

export interface RouteSpend {
  route: string;
  requests: number;
  costUsd: number;
  avgUsd: number;
  webSearches: number;
}

/** Measured AI cost, from what each request really used (server/aiCost.ts). */
export interface AiSpend {
  requests: number;
  costUsd: number;
  avgUsd: number;
  webSearches: number;
  failedCalls: number;
  people: number;
  perPersonUsd: number;
  topPersonUsd: number;
  byRoute: RouteSpend[];
  byModel: { model: string; requests: number; costUsd: number }[];
}

/** A term 3 or more different people asked for: how many people, and how many times in all. */
export interface InterestTerm {
  term: string;
  people: number;
  asks: number;
}

export interface AdminStats {
  generatedAt: string;
  cacheSeconds: number;
  windowDays: number;
  aiCost: { perRequestUsd: number; pricePerMTokUsd: { input: number; output: number }; tokensPerRequest: { input: number; output: number } };
  signups: Metric<{ total: number; last7: number; last30: number }>;
  daily: Metric<DayStats[]>;
  ai30: Metric<{ requests: number; estCostUsd: number }>;
  /** Missing on a server older than this app, null before 0013_ai_calls.sql runs. */
  /** todayUsd is missing from an older server. */
  aiSpend30?: Metric<AiSpend & { todayUsd?: number }>;
  plans: Metric<{ paid: number; free: number; viaInvite?: number; viaGift?: number; family?: number }>;
  subscriptions: Metric<{ customers: number; active: number }>;
  households: Metric<{ households: number; members: number }>;
  recipeBank: Metric<{ total: number; published: number; draft: number }>;
  /** Counted features over the window (0018_feature_use.sql). Missing on an older server. */
  featureUse?: Metric<{ features: Record<string, FeatureCount>; since: string | null }>;
  /** Published recipes, not counting versions, and how many are desserts or bakes. Missing on an older server. */
  dessertBank?: Metric<{ published: number; desserts: number }>;
  /** What people look for: only terms 3+ people asked for (0025_search_interest.sql). Missing on an older server. */
  interest?: Metric<Record<InterestKind, InterestTerm[]>>;
  /** Settings the server reads from Netlify (none of them secret). Missing on an older server. */
  serverConfig?: {
    stripeTrialDays: number;
    /** The AI models used when Admin → AI picks none (AI_MODEL_* on Netlify, or the defaults). */
    aiModels?: Record<'recipes' | 'reading', { model: string; effort: string }>;
    /** Whether BRAVE_SEARCH_API_KEY is set on Netlify (never the key). Missing on an older server. */
    braveSearchKey?: boolean;
  };
}

export async function loadAdminStats(): Promise<AdminStats> {
  if (!AI_URL) throw new Error('Stats need the hosted web app (EXPO_PUBLIC_AI_URL).');
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  if (!token) throw new Error('Sign in first (Taste → Household).');
  let res: Response;
  try {
    res = await fetch(`${AI_URL.replace(/\/$/, '')}/admin/stats`, { headers: { authorization: `Bearer ${token}` } });
  } catch {
    throw new Error('Couldn’t reach the server. Check your connection and try again.');
  }
  let body: (AdminStats & { error?: string }) | undefined;
  try {
    body = await res.json();
  } catch {
    // Not JSON (e.g. the function isn't deployed yet).
  }
  if (!res.ok || !body || body.error) throw new Error(body?.error ?? `Stats aren't available right now (${res.status}).`);
  return body;
}

export const usd = (n: number) => `$${n.toFixed(2)}`;

/** Dollars, or cents for amounts under 10¢ (AI requests cost fractions of a cent): "$1.20", "4.5¢", "0.31¢". */
export const money = (n: number) => {
  if (n === 0 || n >= 0.1) return usd(n);
  const cents = n * 100;
  return `${cents.toFixed(cents >= 1 ? 1 : 2)}¢`;
};

/** What each AI route is, in the owner's words. */
export const AI_ROUTE_LABELS: Record<string, string> = {
  recipes: 'Recipe ideas',
  'find-recipes': 'Find on your sites',
  receipt: 'Receipt scans',
  'food-photo': 'Food photos',
  'parse-items': 'Typed or spoken lists',
  'read-recipe-text': 'Video captions',
};
