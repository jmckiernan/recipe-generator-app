// The owner dashboard's numbers (GET /api/admin/stats, netlify/functions/admin.mts).
//
// Security:
// - Who is calling comes from their Supabase login token (signedInUser), never
//   from anything the app sends about itself.
// - Admin is the app's existing rule: the account is listed in public.app_admins
//   (migration 0005_app_settings.sql), the same list the database's is_admin()
//   reads for the Admin screen. We read it here with the server's secret key, so
//   the decision is made on the server. If the list can't be read, nobody is admin.
// - Everyone else gets 401 (not signed in) or 403 (signed in, not an admin).
//
// Read only: every query here is a GET/HEAD. Nothing is written, not even the
// cache (that lives in this function's memory for a few minutes).
//
// A metric whose table is missing (e.g. billing_customers before migration
// 0009 runs) comes back as { value: null, note } instead of failing the page.
//
// AI cost: measured from public.ai_calls (0013_ai_calls.sql), where the server
// records each request's real token counts and price. The estimate below is
// only for the daily chart and for before that table exists.
//
// Feature use: counts only, from public.feature_use (0018_feature_use.sql): how many
// people used each counted feature in the window, and how many times. The Desserts card
// compares them with the recipe bank's share of desserts and bakes.
//
// What people look for: from public.interest_counts() (0025_search_interest.sql), which
// only ever returns terms 3 or more different people asked for, never who asked.

import { AI_PRICE_USD_PER_MTOK, AI_TOKENS_PER_REQUEST_ESTIMATE, EST_AI_COST_PER_REQUEST_USD, estimateAiCostUsd } from './aiEstimate.js';
import { signedInUser } from './auth.js';
import type { AiModelChoice, AiTask } from './aiModels.js';
import { type CacheStore, memoryCache } from './limits.js';
import { supabaseHeaders } from './supabaseKey.js';

// ---------- Estimated AI cost (server/aiEstimate.ts) ----------

export { AI_PRICE_USD_PER_MTOK, AI_TOKENS_PER_REQUEST_ESTIMATE, EST_AI_COST_PER_REQUEST_USD, estimateAiCostUsd } from './aiEstimate.js';

// ---------- Shape of the answer ----------

/** A number that may be missing (table not there yet, or Supabase failed). */
export interface Metric<T> {
  value: T | null;
  note?: string;
}

export interface DayStats {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  /** People with at least one metered request (AI or video search) that day. */
  activeUsers: number;
  aiRequests: number;
  estAiCostUsd: number;
}

/** One AI feature's measured cost. */
export interface RouteSpend {
  route: string;
  requests: number;
  costUsd: number;
  /** Average cost of one request. */
  avgUsd: number;
  webSearches: number;
}

export interface AiSpend {
  requests: number;
  costUsd: number;
  avgUsd: number;
  webSearches: number;
  /** Claude calls that errored (their cost, if any, isn't counted). */
  failedCalls: number;
  /** People with at least one AI request. */
  people: number;
  /** Average AI cost per person who used AI. */
  perPersonUsd: number;
  /** The most AI cost run up by one person: the account to watch. */
  topPersonUsd: number;
  /** Costliest feature first. */
  byRoute: RouteSpend[];
  byModel: { model: string; requests: number; costUsd: number }[];
}

export interface AdminStats {
  generatedAt: string;
  /** How long the server keeps this answer before asking the database again. */
  cacheSeconds: number;
  windowDays: number;
  aiCost: { perRequestUsd: number; pricePerMTokUsd: { input: number; output: number }; tokensPerRequest: typeof AI_TOKENS_PER_REQUEST_ESTIMATE };
  signups: Metric<{ total: number; last7: number; last30: number }>;
  /** Oldest first, one entry per UTC day for the last `windowDays` days (today last). */
  daily: Metric<DayStats[]>;
  ai30: Metric<{ requests: number; estCostUsd: number }>;
  /** Measured AI cost over the last `windowDays` days, from ai_calls (missing before 0013_ai_calls.sql). */
  /** Plus todayUsd: what AI cost so far today (UTC), which the daily spending cap compares. */
  aiSpend30: Metric<AiSpend & { todayUsd: number }>;
  /**
   * paid includes Family subscribers (family of them), people on a free week from an
   * invite (viaInvite; missing before 0012_referrals.sql) and on paid time from the
   * admin (viaGift; missing before 0016_admin_controls.sql).
   */
  plans: Metric<{ paid: number; free: number; viaInvite?: number; viaGift?: number; family?: number }>;
  subscriptions: Metric<{ customers: number; active: number }>;
  households: Metric<{ households: number; members: number }>;
  recipeBank: Metric<{ total: number; published: number; draft: number }>;
  /** Each counted feature over the last `windowDays` days (missing before 0018_feature_use.sql). */
  featureUse: Metric<FeatureUse>;
  /** Published recipes (not their quick or high-protein versions), and how many are desserts or bakes. */
  dessertBank: Metric<{ published: number; desserts: number }>;
  /** What people look for over the last `windowDays` days, only terms 3+ people asked for (missing before 0025_search_interest.sql). */
  interest: Metric<Interest>;
  /** Server settings the admin can't change in the app, shown next to the ones they can. */
  /** Set on the server (Netlify), never a key: the trial from STRIPE_TRIAL_DAYS and the AI models from AI_MODEL_*. */
  /** braveSearchKey: whether BRAVE_SEARCH_API_KEY is set (never the key), for Admin → Features. */
  serverConfig: { stripeTrialDays: number; aiModels?: Record<AiTask, AiModelChoice>; braveSearchKey?: boolean };
}

/** People who used a feature, and how many times in all. */
export interface FeatureCount {
  people: number;
  uses: number;
}

export interface FeatureUse {
  /** By feature name (active, meal_dessert, cooked...). Features nobody used are missing. */
  features: Record<string, FeatureCount>;
  /** The first day anything was counted in the window: counting may have started inside it. */
  since: string | null;
}

/** What's counted in 0025_search_interest.sql. */
export const INTEREST_KINDS = ['search', 'restaurant', 'import_site', 'video_site'] as const;
export type InterestKind = (typeof INTEREST_KINDS)[number];

/** A term 3 or more different people asked for: how many people, and how many times in all. */
export interface InterestTerm {
  term: string;
  people: number;
  asks: number;
}

/** By kind, most asked first. */
export type Interest = Record<InterestKind, InterestTerm[]>;

/** The fewest different people a term needs before it's shown (enforced in interest_counts()). */
export const INTEREST_MIN_PEOPLE = 3;

// ---------- Reading Supabase (GET/HEAD only) ----------

const DAY_MS = 86_400_000;
export const WINDOW_DAYS = 30;
export const STATS_CACHE_MS = 3 * 60_000;
/** Safety caps so one request can't page forever on a big project. */
const MAX_USER_PAGES = 20;
const USER_PAGE = 1000;
const MAX_USAGE_PAGES = 50;
const USAGE_PAGE = 1000;

export const utcDay = (d: Date) => d.toISOString().slice(0, 10);

export class ReadError extends Error {
  constructor(
    message: string,
    readonly missing = false,
  ) {
    super(message);
  }
}

export interface Reader {
  /** Rows from a table (PostgREST query string after `table?`). */
  rows<T>(table: string, query: string): Promise<T[]>;
  /** Exact row count for a table and filter. */
  count(table: string, filter?: string): Promise<number>;
  /** Every sign-up time (from Supabase Auth's admin list), and whether the list was cut short. */
  signupTimes(): Promise<{ times: string[]; truncated: boolean }>;
}

export function supabaseReader(url: string, secretKey: string, fetcher: typeof fetch = fetch): Reader {
  const base = url.replace(/\/$/, '');
  const headers = supabaseHeaders(secretKey);
  const get = (path: string, init: RequestInit = {}) =>
    fetcher(`${base}${path}`, { method: 'GET', ...init, headers: { ...headers, ...(init.headers as object) }, signal: AbortSignal.timeout(8_000) });

  async function fail(res: Response, what: string): Promise<never> {
    let code = '';
    try {
      code = ((await res.json()) as { code?: string }).code ?? '';
    } catch {
      // HEAD responses and errors without a body.
    }
    // PGRST205: table not in the schema cache; PGRST202: function not there; 42P01: relation does not exist.
    const missing = res.status === 404 || code === 'PGRST205' || code === 'PGRST202' || code === '42P01';
    throw new ReadError(`${what} ${res.status}${code ? ` ${code}` : ''}`, missing);
  }

  return {
    async rows<T>(table: string, query: string) {
      const res = await get(`/rest/v1/${table}?${query}`);
      if (!res.ok) await fail(res, table);
      return (await res.json()) as T[];
    },
    async count(table, filter = '') {
      const res = await get(`/rest/v1/${table}?select=*${filter ? `&${filter}` : ''}`, { method: 'HEAD', headers: { prefer: 'count=exact', range: '0-0' } });
      if (!res.ok && res.status !== 206) await fail(res, table);
      const total = Number(res.headers.get('content-range')?.split('/')[1]);
      if (!Number.isFinite(total)) throw new ReadError(`${table}: no count in the answer`);
      return total;
    },
    async signupTimes() {
      const times: string[] = [];
      for (let page = 1; page <= MAX_USER_PAGES; page++) {
        const res = await get(`/auth/v1/admin/users?page=${page}&per_page=${USER_PAGE}`);
        if (!res.ok) await fail(res, 'auth users');
        const users = ((await res.json()) as { users?: { created_at?: string }[] }).users ?? [];
        for (const u of users) if (u.created_at) times.push(u.created_at);
        if (users.length < USER_PAGE) return { times, truncated: false };
      }
      return { times, truncated: true };
    },
  };
}

// ---------- Admin check ----------

/** Is this account in app_admins? Any error means no (fail closed). */
export async function isAdmin(reader: Reader, userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return false;
  try {
    const rows = await reader.rows<{ user_id: string }>('app_admins', `select=user_id&user_id=eq.${userId}&limit=1`);
    return rows.some((r) => r.user_id === userId);
  } catch (e) {
    console.error('admin check failed', e);
    return false;
  }
}

// ---------- Working out the numbers ----------

const noteFor = (e: unknown, table: string) =>
  e instanceof ReadError && e.missing ? `${table} isn't there yet (run its migration).` : `Couldn't read ${table}.`;

async function metric<T>(table: string, work: () => Promise<T>): Promise<Metric<T>> {
  try {
    return { value: await work() };
  } catch (e) {
    if (!(e instanceof ReadError && e.missing)) console.error(`admin stats: ${table}`, e);
    return { value: null, note: noteFor(e, table) };
  }
}

/** The last `days` UTC days, oldest first, ending today. */
export function lastDays(now: Date, days = WINDOW_DAYS): string[] {
  const today = Date.parse(utcDay(now));
  return Array.from({ length: days }, (_, i) => utcDay(new Date(today - (days - 1 - i) * DAY_MS)));
}

interface UsageRow {
  user_id: string;
  day: string;
  kind: string;
  used: number;
}

/** Daily active people and AI requests from usage_daily rows. Days with no rows are 0. */
export function dailyFromUsage(rows: UsageRow[], days: string[], perRequest = EST_AI_COST_PER_REQUEST_USD): DayStats[] {
  const active = new Map<string, Set<string>>();
  const ai = new Map<string, number>();
  for (const r of rows) {
    const day = String(r.day).slice(0, 10);
    if ((r.used ?? 0) > 0) {
      if (!active.has(day)) active.set(day, new Set());
      active.get(day)!.add(r.user_id);
    }
    // ai_reset: use moved aside by Admin → "Reset today's limits"; still real requests.
    if (r.kind === 'ai' || r.kind === 'ai_reset') ai.set(day, (ai.get(day) ?? 0) + (r.used ?? 0));
  }
  return days.map((day) => {
    const aiRequests = ai.get(day) ?? 0;
    return { day, activeUsers: active.get(day)?.size ?? 0, aiRequests, estAiCostUsd: estimateAiCostUsd(aiRequests, perRequest) };
  });
}

/**
 * People on an active free week from an invite who aren't also paid in
 * user_plans (so they aren't counted twice). Before 0012_referrals.sql the
 * table is missing and this throws a "missing" ReadError (no log noise).
 */
export async function inviteOnlyPaid(reader: Reader, nowIso: string, paidFilter: string): Promise<number> {
  const rows = await reader.rows<{ user_id: string }>('referral_rewards', `select=user_id&bonus_until=gt.${encodeURIComponent(nowIso)}&limit=5000`);
  const ids = [...new Set(rows.map((r) => r.user_id).filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  let alsoPaid = 0;
  for (let i = 0; i < ids.length; i += 100) {
    alsoPaid += await reader.count('user_plans', `${paidFilter}&user_id=in.(${ids.slice(i, i + 100).join(',')})`);
  }
  return ids.length - alsoPaid;
}

/**
 * People on paid time from the admin (plan_grants, 0016_admin_controls.sql) who aren't also paid in
 * user_plans or on a free week from an invite (those are counted already).
 * Before that runs the table is missing and this throws a "missing" ReadError.
 */
export async function giftOnlyPaid(reader: Reader, nowIso: string, paidFilter: string): Promise<number> {
  const rows = await reader.rows<{ user_id: string }>('plan_grants', `select=user_id&paid_until=gt.${encodeURIComponent(nowIso)}&limit=5000`);
  let invited = new Set<string>();
  try {
    const inv = await reader.rows<{ user_id: string }>('referral_rewards', `select=user_id&bonus_until=gt.${encodeURIComponent(nowIso)}&limit=5000`);
    invited = new Set(inv.map((r) => r.user_id));
  } catch (e) {
    if (!(e instanceof ReadError && e.missing)) throw e;
  }
  const ids = [...new Set(rows.map((r) => r.user_id).filter((id) => /^[0-9a-f-]{36}$/i.test(id) && !invited.has(id)))];
  let alsoPaid = 0;
  for (let i = 0; i < ids.length; i += 100) {
    alsoPaid += await reader.count('user_plans', `${paidFilter}&user_id=in.(${ids.slice(i, i + 100).join(',')})`);
  }
  return ids.length - alsoPaid;
}

export interface AiCallRow {
  user_id: string | null;
  route: string;
  models: string;
  cost_usd: number | string;
  web_searches: number;
  failed_calls: number;
  created_at?: string;
}

const money = (n: number) => Math.round(n * 1e6) / 1e6;

/** What AI cost so far today (UTC), the number the spending cap compares (ai_spend_today in 0016). */
export function aiSpentTodayFromRows(rows: AiCallRow[], now: Date): number {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return money(rows.reduce((n, r) => (r.created_at && Date.parse(r.created_at) >= midnight ? n + Math.max(0, Number(r.cost_usd) || 0) : n), 0));
}

/** Totals, per feature, per model and per person from ai_calls rows. */
export function aiSpendFromRows(rows: AiCallRow[]): AiSpend {
  const routes = new Map<string, RouteSpend>();
  const models = new Map<string, { model: string; requests: number; costUsd: number }>();
  const people = new Map<string, number>();
  let costUsd = 0;
  let webSearches = 0;
  let failedCalls = 0;
  for (const r of rows) {
    const cost = Math.max(0, Number(r.cost_usd) || 0);
    costUsd += cost;
    webSearches += r.web_searches ?? 0;
    failedCalls += r.failed_calls ?? 0;
    const route = routes.get(r.route) ?? { route: r.route, requests: 0, costUsd: 0, avgUsd: 0, webSearches: 0 };
    route.requests++;
    route.costUsd += cost;
    route.webSearches += r.web_searches ?? 0;
    routes.set(r.route, route);
    const model = r.models || 'unknown';
    const m = models.get(model) ?? { model, requests: 0, costUsd: 0 };
    m.requests++;
    m.costUsd += cost;
    models.set(model, m);
    if (r.user_id) people.set(r.user_id, (people.get(r.user_id) ?? 0) + cost);
  }
  const perPerson = [...people.values()];
  return {
    requests: rows.length,
    costUsd: money(costUsd),
    avgUsd: rows.length ? money(costUsd / rows.length) : 0,
    webSearches,
    failedCalls,
    people: people.size,
    perPersonUsd: people.size ? money(costUsd / people.size) : 0,
    topPersonUsd: money(Math.max(0, ...perPerson)),
    byRoute: [...routes.values()]
      .map((x) => ({ ...x, costUsd: money(x.costUsd), avgUsd: money(x.costUsd / x.requests) }))
      .sort((a, b) => b.costUsd - a.costUsd || b.requests - a.requests),
    byModel: [...models.values()].map((x) => ({ ...x, costUsd: money(x.costUsd) })).sort((a, b) => b.costUsd - a.costUsd),
  };
}

async function aiCallRows(reader: Reader, fromIso: string): Promise<AiCallRow[]> {
  const all: AiCallRow[] = [];
  for (let page = 0; page < MAX_USAGE_PAGES; page++) {
    const rows = await reader.rows<AiCallRow>(
      'ai_calls',
      `select=user_id,route,models,cost_usd,web_searches,failed_calls,created_at&created_at=gte.${encodeURIComponent(fromIso)}&order=id.asc&limit=${USAGE_PAGE}&offset=${page * USAGE_PAGE}`,
    );
    all.push(...rows);
    if (rows.length < USAGE_PAGE) break;
  }
  return all;
}

interface FeatureRow {
  user_id: string;
  day: string;
  feature: string;
  used: number;
}

/** People and uses per feature from feature_use rows. A row with no uses counts nobody. */
export function featureUseFromRows(rows: FeatureRow[]): FeatureUse {
  const people = new Map<string, Set<string>>();
  const uses = new Map<string, number>();
  let since: string | null = null;
  for (const r of rows) {
    const used = Math.max(0, Number(r.used) || 0);
    if (!used) continue;
    const day = String(r.day).slice(0, 10);
    if (!since || day < since) since = day;
    if (!people.has(r.feature)) people.set(r.feature, new Set());
    people.get(r.feature)!.add(r.user_id);
    uses.set(r.feature, (uses.get(r.feature) ?? 0) + used);
  }
  const features: Record<string, FeatureCount> = {};
  for (const [f, who] of people) features[f] = { people: who.size, uses: uses.get(f) ?? 0 };
  return { features, since };
}

interface InterestRow {
  kind: string;
  term: string;
  people: number;
  asks: number;
}

/**
 * interest_counts() rows grouped by kind. The database already leaves out terms fewer than 3
 * people asked for; they're dropped here too, so a change there can't show one.
 */
export function interestFromRows(rows: InterestRow[]): Interest {
  const out: Interest = { search: [], restaurant: [], import_site: [], video_site: [] };
  for (const r of rows) {
    const people = Number(r.people) || 0;
    if (!(INTEREST_KINDS as readonly string[]).includes(r.kind) || people < INTEREST_MIN_PEOPLE || typeof r.term !== 'string') continue;
    out[r.kind as InterestKind].push({ term: r.term, people, asks: Math.max(people, Number(r.asks) || 0) });
  }
  for (const k of INTEREST_KINDS) out[k].sort((a, b) => b.people - a.people || b.asks - a.asks || a.term.localeCompare(b.term));
  return out;
}

async function featureRows(reader: Reader, from: string): Promise<FeatureRow[]> {
  const all: FeatureRow[] = [];
  for (let page = 0; page < MAX_USAGE_PAGES; page++) {
    const rows = await reader.rows<FeatureRow>(
      'feature_use',
      `select=user_id,day,feature,used&day=gte.${from}&order=day.asc,user_id.asc,feature.asc&limit=${USAGE_PAGE}&offset=${page * USAGE_PAGE}`,
    );
    all.push(...rows);
    if (rows.length < USAGE_PAGE) break;
  }
  return all;
}

/** Published recipes that aren't versions of another, and those of them tagged dessert or baking. */
export const BANK_MAINS = 'status=eq.published&variant_of=is.null';
export const BANK_SWEETS = `${BANK_MAINS}&tags=ov.${encodeURIComponent('{dessert,baking}')}`;

async function usageRows(reader: Reader, from: string): Promise<UsageRow[]> {
  const all: UsageRow[] = [];
  for (let page = 0; page < MAX_USAGE_PAGES; page++) {
    const rows = await reader.rows<UsageRow>(
      'usage_daily',
      `select=user_id,day,kind,used&day=gte.${from}&order=day.asc,user_id.asc,kind.asc&limit=${USAGE_PAGE}&offset=${page * USAGE_PAGE}`,
    );
    all.push(...rows);
    if (rows.length < USAGE_PAGE) break;
  }
  return all;
}

export async function computeStats(reader: Reader, now = new Date(), serverConfig: AdminStats['serverConfig'] = { stripeTrialDays: 0 }): Promise<AdminStats> {
  const days = lastDays(now);
  const nowIso = now.toISOString();

  const live = `or=(paid_until.is.null,paid_until.gt.${encodeURIComponent(nowIso)})`;
  // Individual ('paid') and Family ('family', 0014_family_plan.sql) both pay.
  const paidFilter = `plan=in.(paid,family)&${live}`;
  const [signups, daily, paid, subscriptions, households, recipeBank, viaInvite, viaGift, aiSpend30, featureUse, dessertBank, interest] = await Promise.all([
    metric('auth users', async () => {
      const { times, truncated } = await reader.signupTimes();
      const since = (d: number) => times.filter((t) => Date.parse(t) >= now.getTime() - d * DAY_MS).length;
      if (truncated) console.warn('admin stats: sign-up list cut short');
      return { total: times.length, last7: since(7), last30: since(30) };
    }),
    metric('usage_daily', async () => dailyFromUsage(await usageRows(reader, days[0]), days)),
    metric('user_plans', async () => {
      const [all, family] = await Promise.all([reader.count('user_plans', paidFilter), reader.count('user_plans', `plan=eq.family&${live}`)]);
      return { all, family };
    }),
    metric('billing_customers', async () => {
      const [customers, active] = await Promise.all([
        reader.count('billing_customers'),
        reader.count('billing_customers', 'subscription_status=in.(active,trialing,past_due)'),
      ]);
      return { customers, active };
    }),
    metric('households', async () => {
      const [h, m] = await Promise.all([reader.count('households'), reader.count('household_members')]);
      return { households: h, members: m };
    }),
    metric('recipe_bank', async () => {
      const [total, published, draft] = await Promise.all([
        reader.count('recipe_bank'),
        reader.count('recipe_bank', 'status=eq.published'),
        reader.count('recipe_bank', 'status=eq.draft'),
      ]);
      return { total, published, draft };
    }),
    metric('referral_rewards', () => inviteOnlyPaid(reader, nowIso, paidFilter)),
    metric('plan_grants', () => giftOnlyPaid(reader, nowIso, paidFilter)),
    metric('ai_calls', async () => {
      const rows = await aiCallRows(reader, `${days[0]}T00:00:00Z`);
      return { ...aiSpendFromRows(rows), todayUsd: aiSpentTodayFromRows(rows, now) };
    }),
    metric('feature_use', async () => featureUseFromRows(await featureRows(reader, days[0]))),
    metric('recipe_bank', async () => {
      const [published, desserts] = await Promise.all([reader.count('recipe_bank', BANK_MAINS), reader.count('recipe_bank', BANK_SWEETS)]);
      return { published, desserts };
    }),
    // A stable function, read with GET like the tables (PostgREST /rpc).
    metric('interest_counts', async () => interestFromRows(await reader.rows<InterestRow>('rpc/interest_counts', `p_days=${WINDOW_DAYS}`))),
  ]);

  // A free week from an invite and paid time from the admin count as paid. Before
  // 0012 / 0016 those tables are missing: just leave them out.
  const invite = viaInvite.value ?? 0;
  const gift = viaGift.value ?? 0;
  const paidTotal = paid.value === null ? null : paid.value.all + invite + gift;
  const plans: Metric<{ paid: number; free: number; viaInvite?: number; viaGift?: number; family?: number }> =
    paidTotal === null
      ? { value: null, note: paid.note }
      : signups.value === null
        ? { value: null, note: `Paid: ${paidTotal}. Free needs the sign-up count, which couldn't be read.` }
        : {
            value: {
              paid: paidTotal,
              free: Math.max(0, signups.value.total - paidTotal),
              ...(viaInvite.value !== null ? { viaInvite: viaInvite.value } : {}),
              ...(viaGift.value !== null ? { viaGift: viaGift.value } : {}),
              ...(paid.value?.family ? { family: paid.value.family } : {}),
            },
          };

  const ai30: Metric<{ requests: number; estCostUsd: number }> =
    daily.value === null
      ? { value: null, note: daily.note }
      : (() => {
          const requests = daily.value.reduce((n, d) => n + d.aiRequests, 0);
          return { value: { requests, estCostUsd: estimateAiCostUsd(requests) } };
        })();

  return {
    generatedAt: nowIso,
    cacheSeconds: STATS_CACHE_MS / 1000,
    windowDays: WINDOW_DAYS,
    aiCost: { perRequestUsd: EST_AI_COST_PER_REQUEST_USD, pricePerMTokUsd: AI_PRICE_USD_PER_MTOK, tokensPerRequest: AI_TOKENS_PER_REQUEST_ESTIMATE },
    signups,
    daily,
    ai30,
    aiSpend30,
    plans,
    subscriptions,
    households,
    recipeBank,
    featureUse,
    dessertBank,
    interest,
    serverConfig,
  };
}

// ---------- The request ----------

export interface StatsDeps {
  supabaseUrl?: string;
  anonKey?: string;
  secretKey?: string;
  fetcher?: typeof fetch;
  now?: () => Date;
  /** Where the finished answer is kept for a few minutes (the same for every admin). */
  cache?: CacheStore;
  /** STRIPE_TRIAL_DAYS as the billing function reads it (0 = none). */
  stripeTrialDays?: number;
  /** The AI models the server uses when Admin → AI picks none. */
  aiModels?: Record<AiTask, AiModelChoice>;
  /** Whether BRAVE_SEARCH_API_KEY is set on the server (Admin → Features, recipe site search). */
  braveSearchKey?: boolean;
}

export interface StatsReply {
  status: number;
  body: AdminStats | { error: string };
}

/** Shared by every request this function instance serves. */
export const statsCache = memoryCache(4);
const CACHE_KEY = 'admin-stats-v3';

export async function handleAdminStats(req: Request, deps: StatsDeps): Promise<StatsReply> {
  const fetcher = deps.fetcher ?? fetch;
  const user = await signedInUser(req, deps.supabaseUrl, deps.anonKey, fetcher);
  if (!user) return { status: 401, body: { error: 'Sign in with your admin account first.' } };
  if (!deps.supabaseUrl || !deps.secretKey) return { status: 503, body: { error: 'Stats need SUPABASE_SECRET_KEY on the server.' } };

  const reader = supabaseReader(deps.supabaseUrl, deps.secretKey, fetcher);
  // Checked on every request (never cached), so removing someone from app_admins takes effect at once.
  if (!(await isAdmin(reader, user.id))) return { status: 403, body: { error: 'Only the app’s admin can see these numbers.' } };

  const cache = deps.cache ?? statsCache;
  const hit = (await cache.get(CACHE_KEY)) as AdminStats | undefined;
  if (hit) return { status: 200, body: hit };
  const stats = await computeStats(reader, deps.now?.() ?? new Date(), {
    stripeTrialDays: deps.stripeTrialDays ?? 0,
    ...(deps.aiModels ? { aiModels: deps.aiModels } : {}),
    ...(deps.braveSearchKey !== undefined ? { braveSearchKey: deps.braveSearchKey } : {}),
  });
  await cache.put(CACHE_KEY, stats, STATS_CACHE_MS);
  return { status: 200, body: stats };
}
