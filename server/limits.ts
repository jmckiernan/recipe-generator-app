// Per-user limits and a shared answer cache.
//
// The hosted app (netlify/functions/api.mts) backs both with Supabase
// (migrations 0004_usage_limits.sql and 0014_family_plan.sql) using the
// project's secret key. The local server uses only the in-memory cache and has
// no limits. On a Family plan the whole household shares one allowance.

import { createHash } from 'node:crypto';
import type { AiLedger } from './aiCost.js';
import { DEFAULT_FEATURE_ACCESS, FEATURE_SETTING_KEY, type FeatureAccess, parseFeatureAccess } from './features.js';

/** ai: per day. site_search (searching your recipe sites, which runs web searches): per month. youtube_search: per day. */
export type QuotaKind = 'youtube_search' | 'ai' | 'site_search';

export interface Quota {
  allowed: boolean;
  plan: 'free' | 'paid' | 'family';
  kind: QuotaKind;
  used: number;
  limit: number;
  /** Per day or per month (missing before migration 0014: per day). */
  period?: 'day' | 'month';
  /** On a Family plan the count is the whole household's. */
  shared?: boolean;
}

/** Counts one signed-in person's use of the costly calls. */
export interface Meter {
  /** Take `n` if they all fit in this period; otherwise nothing is taken and `allowed` is false. */
  take(kind: QuotaKind, n?: number): Promise<Quota>;
  /** Give `n` back after a call that failed. */
  refund(kind: QuotaKind, n?: number): Promise<void>;
  /** This period's use, without taking any. */
  peek(kind: QuotaKind): Promise<Quota | undefined>;
}

export interface CacheStore {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown, ttlMs: number): Promise<void>;
}

/** What each request may carry: who is asking (meter), the cache, where AI costs go, and fetch (for tests). */
export interface ApiContext {
  meter?: Meter;
  /** Records what each AI request cost (server/aiCost.ts). */
  ledger?: AiLedger;
  cache?: CacheStore;
  fetch?: typeof fetch;
  /** Which features need the paid plan (the admin's choice, server/features.ts). */
  featureAccess?: () => Promise<FeatureAccess>;
}

// ---------- In memory (per function instance; short-lived but free) ----------

export function memoryCache(max = 500): CacheStore {
  const m = new Map<string, { until: number; value: unknown }>();
  return {
    async get(key) {
      const hit = m.get(key);
      if (!hit) return undefined;
      if (hit.until < Date.now()) {
        m.delete(key);
        return undefined;
      }
      return hit.value;
    },
    async put(key, value, ttlMs) {
      if (m.size >= max) m.clear();
      m.set(key, { until: Date.now() + ttlMs, value });
    },
  };
}

/** Shared by every request in this process. */
export const processCache = memoryCache();

// ---------- Supabase ----------

/**
 * PostgREST headers for a server key. New secret keys (sb_secret_…) go only in
 * `apikey`; sending one as a Bearer token is rejected as an invalid JWT. The
 * legacy service_role key is a JWT, so it goes in both.
 */
export function supabaseHeaders(key: string): Record<string, string> {
  return {
    apikey: key,
    ...(key.startsWith('eyJ') ? { authorization: `Bearer ${key}` } : {}),
    'content-type': 'application/json',
  };
}

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export interface SupabaseServer {
  cache: CacheStore;
  meterFor(userId: string): Meter;
  /** The admin's free / paid choice per feature, kept for a minute; the defaults if it can't be read. */
  featureAccess(): Promise<FeatureAccess>;
}

/** How long the server keeps the admin's free / paid choice before reading it again. */
export const FEATURE_ACCESS_TTL_MS = 60_000;
let featureAccessCache: { url: string; until: number; value: FeatureAccess } | undefined;

/**
 * Cache and meter on Supabase. If Supabase can't be reached (or the migration
 * hasn't been run) requests still go through: limits fail open and the cache
 * falls back to memory, with the error logged.
 */
export function supabaseServer(url: string, key: string, fetcher: typeof fetch = fetch): SupabaseServer {
  const base = `${url.replace(/\/$/, '')}/rest/v1`;
  const headers = supabaseHeaders(key);
  const call = (path: string, init: RequestInit = {}) =>
    fetcher(`${base}/${path}`, { ...init, headers: { ...headers, ...(init.headers as object) }, signal: AbortSignal.timeout(4_000) });

  const local = processCache;
  const cache: CacheStore = {
    async get(k) {
      const hit = await local.get(k);
      if (hit !== undefined) return hit;
      try {
        const now = encodeURIComponent(new Date().toISOString());
        const res = await call(`api_cache?select=value,expires_at&key=eq.${hashKey(k)}&expires_at=gt.${now}`);
        if (!res.ok) throw new Error(`api_cache read ${res.status}`);
        const rows = (await res.json()) as { value: unknown; expires_at: string }[];
        if (!rows[0]) return undefined;
        await local.put(k, rows[0].value, Math.max(0, Date.parse(rows[0].expires_at) - Date.now()));
        return rows[0].value;
      } catch (e) {
        console.error('cache read failed', e);
        return undefined;
      }
    },
    async put(k, value, ttlMs) {
      await local.put(k, value, ttlMs);
      try {
        const res = await call('api_cache?on_conflict=key', {
          method: 'POST',
          headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({ key: hashKey(k), value, expires_at: new Date(Date.now() + ttlMs).toISOString() }),
        });
        if (!res.ok) throw new Error(`api_cache write ${res.status}`);
        // Now and then, clear out expired rows.
        if (Math.random() < 0.02) {
          await call(`api_cache?expires_at=lt.${encodeURIComponent(new Date().toISOString())}`, {
            method: 'DELETE',
            headers: { prefer: 'return=minimal' },
          });
        }
      } catch (e) {
        console.error('cache write failed', e);
      }
    },
  };

  const rpc = async (userId: string, kind: QuotaKind, amount: number): Promise<Quota> => {
    const res = await call('rpc/use_quota', {
      method: 'POST',
      body: JSON.stringify({ p_user: userId, p_kind: kind, p_amount: amount }),
    });
    if (!res.ok) throw new Error(`use_quota ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as Quota;
  };

  async function featureAccess(): Promise<FeatureAccess> {
    const now = Date.now();
    if (featureAccessCache && featureAccessCache.url === url && featureAccessCache.until > now) return featureAccessCache.value;
    let value: FeatureAccess;
    let ttl = FEATURE_ACCESS_TTL_MS;
    try {
      const res = await call(`app_settings?select=value&key=eq.${FEATURE_SETTING_KEY}`);
      if (!res.ok) throw new Error(`app_settings read ${res.status}`);
      const rows = (await res.json()) as { value: unknown }[];
      value = parseFeatureAccess(rows[0]?.value);
    } catch (e) {
      // Can't read the choice: the defaults, the same as before the admin saved one; try again soon.
      console.error('feature access read failed; using the defaults', e);
      value = { ...DEFAULT_FEATURE_ACCESS };
      ttl = 10_000;
    }
    featureAccessCache = { url, until: now + ttl, value };
    return value;
  }

  return {
    cache,
    featureAccess,
    meterFor(userId) {
      return {
        async take(kind, n = 1) {
          try {
            return await rpc(userId, kind, n);
          } catch (e) {
            console.error('quota check failed; allowing this request', e);
            return { allowed: true, plan: 'free', kind, used: 0, limit: 0 };
          }
        },
        async refund(kind, n = 1) {
          await rpc(userId, kind, -n).catch((e: unknown) => console.error('quota refund failed', e));
        },
        async peek(kind) {
          return rpc(userId, kind, 0).catch((e: unknown) => {
            console.error('quota read failed', e);
            return undefined;
          });
        },
      };
    },
  };
}

// ---------- Messages ----------

export class QuotaError extends Error {
  status = 429;
  constructor(
    message: string,
    public quota: Quota,
  ) {
    super(message);
  }
}

/** Why a request was refused, in plain English (server/language.ts has the Spanish). */
export function quotaMessage(q: Quota, asked = 1): string {
  const left = Math.max(0, q.limit - q.used);
  const free = q.plan === 'free' ? 'free ' : '';
  // Family: one allowance for the whole household.
  const used = (what: string) => (q.shared ? `Your household has used its ${q.limit} shared ${what}` : `You've used your ${q.limit} ${free}${what}`);
  if (q.kind === 'youtube_search') {
    if (left > 0 && asked > left) {
      return `This search needs ${asked} YouTube searches (one per creator) and you have ${left} left today. Pick fewer creators, or search all of YouTube.`;
    }
    return `${used('YouTube searches')} for today. They reset at midnight UTC. Your creators' latest videos and pasted links still work.`;
  }
  if (q.kind === 'site_search') {
    return `${used('recipe-site searches')} for this month. They reset on the 1st (UTC).`;
  }
  return `${used('AI requests')} for today. They reset at midnight UTC.`;
}

/** Throws a QuotaError when `q` was refused. */
export function requireQuota(q: Quota, asked = 1): Quota {
  if (!q.allowed) throw new QuotaError(quotaMessage(q, asked), q);
  return q;
}
