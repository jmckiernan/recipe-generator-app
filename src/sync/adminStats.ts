// The owner dashboard's numbers, from GET /api/admin/stats (netlify/functions/admin.mts).
// The server checks who you are from your login token and that you're in app_admins;
// this only sends the token and reads the answer. Types mirror server/adminStats.ts.

import { getSupabase } from './supabase';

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

export interface AdminStats {
  generatedAt: string;
  cacheSeconds: number;
  windowDays: number;
  aiCost: { perRequestUsd: number; pricePerMTokUsd: { input: number; output: number }; tokensPerRequest: { input: number; output: number } };
  signups: Metric<{ total: number; last7: number; last30: number }>;
  daily: Metric<DayStats[]>;
  ai30: Metric<{ requests: number; estCostUsd: number }>;
  plans: Metric<{ paid: number; free: number; viaInvite?: number; viaGift?: number }>;
  subscriptions: Metric<{ customers: number; active: number }>;
  households: Metric<{ households: number; members: number }>;
  recipeBank: Metric<{ total: number; published: number; draft: number }>;
  /** Settings the server reads from Netlify (none of them secret). Missing on an older server. */
  serverConfig?: { stripeTrialDays: number };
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
