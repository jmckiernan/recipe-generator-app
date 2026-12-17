// A small in-memory stand-in for the Supabase project the app talks to: GoTrue
// (email + 6-digit code), PostgREST (tables, filters, upserts, RPCs), row-level
// security as written in supabase/migrations, and Realtime postgres_changes.
// Only what the app and the Netlify functions really call is here.
//
// Every test gets its own namespace (the x-e2e-ns header the browser context
// sends, or a /ns/<name> prefix the functions use), so tests running in parallel
// never see each other's users, households or settings.

import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { isoToMicros, stamp } from './clock';
import { acceptWebSocket, type WsConn } from './ws';
import { BANK_SEED } from '../fixtures/bank';
import { clearSettingsCache } from '../../server/settings';
import { INTEREST_KINDS, interestTerm, type InterestKind } from '../../src/domain/interest';

export type Row = Record<string, unknown>;

/** The portion check in 0010 and 0021_adult_portions. */
const PORTION_SIZES = ['small_adult', 'adult', 'large_adult', 'xl_adult', 'teen', 'child', 'small'];

export const ANON_KEY = 'e2e-anon-key';
export const SECRET_KEY = 'sb_secret_e2e_fake_service_key';
const JWT_SECRET = 'e2e-jwt-secret-not-real';

export interface User {
  id: string;
  email: string;
  created_at: string;
  email_confirmed_at: string | null;
  last_sign_in_at: string | null;
}

type Role = 'anon' | 'authenticated' | 'service_role';
interface Ctx {
  ns: Ns;
  role: Role;
  uid: string | null;
}

type Op = 'select' | 'insert' | 'update' | 'delete';

interface TableDef {
  pk: string[];
  unique?: string[][];
  /** Server stamps updated_at / updated_by on every write (touch_updated_at). */
  touch?: boolean;
  /** In the supabase_realtime publication. */
  realtime?: boolean;
  defaults?: (ctx: Ctx) => Row;
  /** Row-level security for anon / authenticated (service_role bypasses it). */
  read?: (ctx: Ctx, row: Row) => boolean;
  write?: (ctx: Ctx, row: Row) => boolean;
  grants: Partial<Record<'anon' | 'authenticated', Op[]>>;
  /** Check constraints, as Postgres would raise them. Returns the constraint name that fails. */
  check?: (row: Row) => string | undefined;
}

const member = (ctx: Ctx, row: Row) =>
  !!ctx.uid && ctx.ns.rows('household_members').some((m) => m.household_id === row.household_id && m.user_id === ctx.uid);
const own = (ctx: Ctx, row: Row) => !!ctx.uid && row.user_id === ctx.uid;
const isAdminUid = (ns: Ns, uid: string | null) => !!uid && ns.rows('app_admins').some((a) => a.user_id === uid);
const nowIso = () => new Date().toISOString();
const RW: Op[] = ['select', 'insert', 'update'];

const householdTable = (pk: string[] = ['id'], extra: Partial<TableDef> = {}): TableDef => ({
  pk,
  touch: true,
  realtime: true,
  read: member,
  write: member,
  grants: { authenticated: RW },
  ...extra,
});

const len = (v: unknown) => (typeof v === 'string' ? [...v].length : 0);

export const TABLES: Record<string, TableDef> = {
  households: {
    pk: ['id'],
    unique: [['invite_code']],
    read: (ctx, r) => member(ctx, { household_id: r.id }),
    write: (ctx, r) => member(ctx, { household_id: r.id }),
    grants: { authenticated: ['select', 'update'] },
    check: (r) => (len(r.name) < 1 || len(r.name) > 60 ? 'households_name_check' : undefined),
  },
  household_members: {
    pk: ['household_id', 'user_id'],
    unique: [['user_id']],
    realtime: true,
    read: member,
    grants: { authenticated: ['select'] },
    check: (r) =>
      len(r.display_name) > 40
        ? 'household_members_display_name_check'
        : r.portion !== undefined && !PORTION_SIZES.includes(String(r.portion))
          ? 'household_members_portion_check'
          : undefined,
  },
  items: householdTable(),
  shopping: householdTable(),
  recipes: householdTable(['household_id', 'id']),
  waste_log: householdTable(['id'], {
    check: (r) => (r.outcome !== 'used' && r.outcome !== 'tossed' ? 'waste_log_outcome_check' : undefined),
  }),
  bookmarks: householdTable(['household_id', 'id']),
  household_people: householdTable(['id'], {
    check: (r) =>
      len(r.name) < 1 || len(r.name) > 40
        ? 'household_people_name_check'
        : !PORTION_SIZES.includes(String(r.portion ?? 'child'))
          ? 'household_people_portion_check'
          : undefined,
  }),
  meal_plan_cooks: householdTable(['household_id', 'plan_date'], {
    check: (r) =>
      r.recipe_title != null && len(r.recipe_title) > 200
        ? 'meal_plan_cooks_recipe_title_check'
        : r.cook_kind != null && r.cook_kind !== 'member' && r.cook_kind !== 'person'
          ? 'meal_plan_cooks_cook_kind_check'
          : r.cook_name != null && len(r.cook_name) > 80
            ? 'meal_plan_cooks_cook_name_check'
            : undefined,
  }),
  meal_plan_daytime_cooks: householdTable(['household_id', 'plan_date', 'meal'], {
    check: (r) =>
      r.meal !== 'breakfast' && r.meal !== 'lunch'
        ? 'meal_plan_daytime_cooks_meal_check'
        : r.recipe_title != null && len(r.recipe_title) > 200
          ? 'meal_plan_daytime_cooks_recipe_title_check'
          : r.cook_kind != null && r.cook_kind !== 'member' && r.cook_kind !== 'person'
            ? 'meal_plan_daytime_cooks_cook_kind_check'
            : r.cook_name != null && len(r.cook_name) > 80
              ? 'meal_plan_daytime_cooks_cook_name_check'
              : undefined,
  }),
  // 0023: prices you paid, one row per receipt line or typed price.
  prices: householdTable(['id'], {
    check: (r) => {
      const n = (v: unknown) => Number(v);
      const text = (v: unknown, max: number) => v != null && len(v) > max;
      if (len(r.name) < 1 || len(r.name) > 80) return 'prices_name_check';
      if (text(r.brand, 60)) return 'prices_brand_check';
      if (text(r.size, 30)) return 'prices_size_check';
      if (text(r.store, 60)) return 'prices_store_check';
      if (!(n(r.paid) > 0 && n(r.paid) < 10000)) return 'prices_paid_check';
      if (r.count != null && !(n(r.count) >= 1 && n(r.count) <= 10000)) return 'prices_count_check';
      if (r.weight_lb != null && !(n(r.weight_lb) > 0 && n(r.weight_lb) < 1000)) return 'prices_weight_lb_check';
      if (r.source != null && r.source !== 'receipt' && r.source !== 'typed') return 'prices_source_check';
      if (r.currency != null && !/^[A-Z]{3}$/.test(String(r.currency))) return 'prices_currency_check';
      if (text(r.receipt, 40)) return 'prices_receipt_check';
      return undefined;
    },
  }),
  // 0024: meals out, one row per restaurant meal.
  meals_out: householdTable(['id'], {
    check: (r) => {
      const n = (v: unknown) => Number(v);
      const amount = (v: unknown) => v != null && !(n(v) > 0 && n(v) < 10000);
      if (len(r.place) < 1 || len(r.place) > 60) return 'meals_out_place_check';
      if (!(n(r.total) > 0 && n(r.total) < 10000)) return 'meals_out_total_check';
      if (amount(r.subtotal)) return 'meals_out_subtotal_check';
      if (amount(r.tax)) return 'meals_out_tax_check';
      if (amount(r.tip)) return 'meals_out_tip_check';
      if (r.category != null && !['fast_food', 'restaurant', 'cafe', 'bar', 'other'].includes(String(r.category))) return 'meals_out_category_check';
      if (r.how != null && !['dine_in', 'takeout', 'delivery'].includes(String(r.how))) return 'meals_out_how_check';
      if (r.people != null && !(n(r.people) >= 1 && n(r.people) <= 50)) return 'meals_out_people_check';
      if (r.dishes != null && (!Array.isArray(r.dishes) || r.dishes.length > 30)) return 'meals_out_dishes_check';
      if (r.source != null && !['receipt', 'screenshot', 'order', 'typed'].includes(String(r.source))) return 'meals_out_source_check';
      if (r.currency != null && !/^[A-Z]{3}$/.test(String(r.currency))) return 'meals_out_currency_check';
      if (r.receipt != null && len(r.receipt) > 40) return 'meals_out_receipt_check';
      return undefined;
    },
  }),
  // 0016: admins may insert / update limits (RLS is_admin()), up to 100,000.
  plan_limits: {
    pk: ['plan', 'kind'],
    read: (ctx) => ctx.role === 'authenticated',
    write: (ctx) => isAdminUid(ctx.ns, ctx.uid),
    grants: { authenticated: ['select', 'insert', 'update'] },
    check: (r) => (typeof r.daily_limit === 'number' && r.daily_limit > 100_000 ? 'plan_limits_daily_limit_max' : undefined),
  },
  plan_grants: { pk: ['user_id'], read: own, grants: { authenticated: ['select'] } },
  admin_activity: { pk: ['id'], grants: {} },
  user_plans: { pk: ['user_id'], read: own, grants: { authenticated: ['select'] } },
  usage_daily: { pk: ['user_id', 'day', 'kind'], read: own, grants: { authenticated: ['select'] } },
  api_cache: { pk: ['key'], grants: {} },
  app_admins: { pk: ['user_id'], grants: {} },
  app_settings: {
    pk: ['key'],
    // 0019: open apps hear about admin changes.
    realtime: true,
    read: () => true,
    write: (ctx) => isAdminUid(ctx.ns, ctx.uid),
    grants: { anon: ['select'], authenticated: ['select', 'insert', 'update'] },
    check: (r) => {
      if (!/^[a-z0-9_]{1,60}$/.test(String(r.key))) return 'app_settings_key_check';
      if (r.key === 'ai_offer_min_good_matches') {
        const v = r.value;
        if (typeof v !== 'number' || v < 0 || v > 20 || Math.trunc(v) !== v) return 'ai_offer_min_good_matches_range';
      }
      return undefined;
    },
  },
  recipe_bank: {
    pk: ['id'],
    read: (_ctx, r) => r.status === 'published' || r.status === 'retired',
    grants: { anon: ['select'], authenticated: ['select'] },
  },
  billing_customers: { pk: ['user_id'], unique: [['stripe_customer_id']], read: own, grants: { authenticated: ['select'] } },
  referral_codes: { pk: ['user_id'], unique: [['code']], read: own, grants: { authenticated: ['select'] } },
  referral_redemptions: {
    pk: ['invitee_id'],
    read: (ctx, r) => !!ctx.uid && (r.invitee_id === ctx.uid || r.referrer_id === ctx.uid),
    grants: { authenticated: ['select'] },
  },
  referral_rewards: { pk: ['user_id'], read: own, grants: { authenticated: ['select'] } },
  ai_calls: { pk: ['id'], grants: {} },
  // 0018: people read their own counts; only count_feature() writes them.
  feature_use: { pk: ['user_id', 'day', 'feature'], read: own, grants: { authenticated: ['select'] } },
  // 0019: no API access; my_account_flags() and the admin_ functions read and change it.
  account_flags: { pk: ['user_id'], grants: {} },
  // 0025: no API access, not even the server's key; count_interest() writes, interest_counts() reads.
  interest_terms: { pk: ['kind', 'term', 'asker'], grants: {} },
};

// ---------- Namespaces ----------

interface Otp {
  code: string;
  sentAt: number;
}

interface FailRule {
  method?: string;
  path: RegExp;
  status: number;
  body: unknown;
  times: number;
}

export class Ns {
  readonly name: string;
  users = new Map<string, User>();
  otps = new Map<string, Otp>();
  tables = new Map<string, Row[]>();
  /** Tables, functions and columns the household database "doesn't have yet" (a migration not run). */
  missingTables = new Set<string>();
  missingFunctions = new Set<string>();
  missingColumns = new Map<string, Set<string>>();
  failRules: FailRule[] = [];
  gates: Gate[] = [];
  /** GoTrue's "only request this after 60 seconds" rule; on by default, like Supabase. */
  otpThrottleMs = 60_000;
  /** Requests seen (method + path), for tests that check what the app asked for. */
  log: { method: string; path: string; role: Role; at: number }[] = [];
  aiSeq = 0;
  activitySeq = 0;

  constructor(name: string) {
    this.name = name;
    this.seed();
  }

  rows(table: string): Row[] {
    let r = this.tables.get(table);
    if (!r) {
      r = [];
      this.tables.set(table, r);
    }
    return r;
  }

  seed() {
    const limits: [string, string, number, string][] = [
      ['free', 'ai', 3, 'day'],
      ['paid', 'ai', 15, 'day'],
      ['family', 'ai', 30, 'day'],
      ['free', 'site_search', 2, 'month'],
      ['paid', 'site_search', 10, 'month'],
      ['family', 'site_search', 15, 'month'],
      ['free', 'youtube_search', 5, 'day'],
      ['paid', 'youtube_search', 50, 'day'],
      ['family', 'youtube_search', 100, 'day'],
    ];
    this.tables.set(
      'plan_limits',
      limits.map(([plan, kind, daily_limit, period]) => ({ plan, kind, daily_limit, period })),
    );
    this.tables.set('app_settings', [{ key: 'ai_offer_min_good_matches', value: 3, updated_at: stamp(), updated_by: null }]);
    this.tables.set(
      'recipe_bank',
      BANK_SEED.map((b) => ({
        id: b.recipe.id,
        recipe: b.recipe,
        status: b.status ?? 'published',
        variant_of: b.recipe.variantOf ?? null,
        variant: b.recipe.variant ?? null,
        origin: 'generated',
        title: b.recipe.title,
        created_at: stamp(),
        updated_at: stamp(),
      })),
    );
  }

  userByEmail(email: string): User | undefined {
    for (const u of this.users.values()) if (u.email === email) return u;
    return undefined;
  }

  ensureUser(email: string, opts: { createdAt?: string; confirmed?: boolean } = {}): User {
    const e = email.trim().toLowerCase();
    let u = this.userByEmail(e);
    if (!u) {
      const at = opts.createdAt ?? nowIso();
      u = { id: randomUUID(), email: e, created_at: at, email_confirmed_at: opts.confirmed === false ? null : opts.confirmed ? at : null, last_sign_in_at: null };
      this.users.set(u.id, u);
    }
    return u;
  }
}

const namespaces = new Map<string, Ns>();
export function ns(name: string): Ns {
  let n = namespaces.get(name);
  if (!n) {
    n = new Ns(name);
    namespaces.set(name, n);
  }
  return n;
}
export function resetNs(name: string) {
  namespaces.delete(name);
  for (const [k, s] of sessionsByAccess) if (s.ns === name) sessionsByAccess.delete(k);
  for (const [k, s] of sessionsByRefresh) if (s.ns === name) sessionsByRefresh.delete(k);
}

// ---------- Tokens ----------

interface Session {
  ns: string;
  uid: string;
  exp: number;
  refresh: string;
}
const sessionsByAccess = new Map<string, Session>();
/** usedAt: when the refresh token was first exchanged (it then works for REFRESH_REUSE_MS). */
const sessionsByRefresh = new Map<string, Session & { access: string; usedAt?: number }>();
/** GoTrue's GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL default. */
const REFRESH_REUSE_MS = 10_000;

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

function makeJwt(payload: object): string {
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

function userJson(u: User) {
  return {
    id: u.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: u.email,
    email_confirmed_at: u.email_confirmed_at,
    phone: '',
    confirmed_at: u.email_confirmed_at,
    last_sign_in_at: u.last_sign_in_at,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { email: u.email, email_verified: !!u.email_confirmed_at },
    identities: [],
    created_at: u.created_at,
    updated_at: u.last_sign_in_at ?? u.created_at,
    is_anonymous: false,
  };
}

/** Signs someone in: a session like GoTrue's /verify answer. */
export function issueSession(n: Ns, u: User, baseUrl: string, expiresIn = 3600) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + expiresIn;
  const access = makeJwt({
    aud: 'authenticated',
    exp,
    iat: now,
    iss: `${baseUrl}/auth/v1`,
    sub: u.id,
    email: u.email,
    phone: '',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    role: 'authenticated',
    aal: 'aal1',
    amr: [{ method: 'otp', timestamp: now }],
    session_id: randomUUID(),
    is_anonymous: false,
    jti: randomUUID(),
  });
  const refresh = b64url(randomBytes(18));
  const s: Session = { ns: n.name, uid: u.id, exp, refresh };
  sessionsByAccess.set(access, s);
  sessionsByRefresh.set(refresh, { ...s, access });
  u.last_sign_in_at = nowIso();
  return { access_token: access, token_type: 'bearer', expires_in: expiresIn, expires_at: exp, refresh_token: refresh, user: userJson(u) };
}

// ---------- HTTP plumbing ----------

function cors(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('access-control-allow-origin', String(req.headers.origin ?? '*'));
  res.setHeader('access-control-allow-credentials', 'true');
  res.setHeader('access-control-allow-methods', 'GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS');
  res.setHeader('access-control-allow-headers', String(req.headers['access-control-request-headers'] ?? '*'));
  res.setHeader('access-control-expose-headers', 'content-range, x-supabase-api-version, content-profile');
  res.setHeader('access-control-max-age', '600');
}

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) {
  const text = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  res.end(status === 204 ? undefined : text);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function bearer(req: IncomingMessage): string | undefined {
  const a = req.headers.authorization;
  return typeof a === 'string' ? a.replace(/^Bearer\s+/i, '') : undefined;
}

class PgError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: string | null = null,
    public hint: string | null = null,
  ) {
    super(message);
  }
  body() {
    return { code: this.code, details: this.details, hint: this.hint, message: this.message };
  }
}

function contextFor(req: IncomingMessage, n: Ns): Ctx {
  const apikey = String(req.headers.apikey ?? '');
  const token = bearer(req);
  if (apikey === SECRET_KEY || token === SECRET_KEY) return { ns: n, role: 'service_role', uid: null };
  if (token && token !== ANON_KEY && token !== apikey) {
    const s = sessionsByAccess.get(token);
    if (!s) throw new PgError(401, 'PGRST301', 'No suitable key or wrong key type');
    if (s.exp * 1000 < Date.now()) throw new PgError(401, 'PGRST303', 'JWT expired');
    return { ns: n, role: 'authenticated', uid: s.uid };
  }
  if (apikey !== ANON_KEY && apikey !== SECRET_KEY) throw new PgError(401, 'PGRST301', 'Invalid API key');
  return { ns: n, role: 'anon', uid: null };
}

// ---------- Filters ----------

function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = '';
  for (const ch of s) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && ch === '(') depth++;
    if (!quoted && ch === ')') depth--;
    if (!quoted && depth === 0 && ch === ',') {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const unquote = (s: string) => (s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s);

function cmp(a: unknown, b: string): number {
  if (a === null || a === undefined) return NaN;
  if (typeof a === 'number') return a - Number(b);
  if (typeof a === 'boolean') return Number(a) - Number(b === 'true');
  const sa = String(a);
  if (/^\d{4}-\d{2}-\d{2}/.test(sa) && /^\d{4}-\d{2}-\d{2}/.test(b)) {
    const ma = isoToMicros(sa);
    const mb = isoToMicros(b);
    if (!Number.isNaN(ma) && !Number.isNaN(mb)) return ma - mb;
  }
  return sa < b ? -1 : sa > b ? 1 : 0;
}

function likeToRe(p: string, flags: string) {
  return new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[%*]/g, '.*').replace(/_/g, '.')}$`, flags);
}

function test1(row: Row, col: string, opExpr: string): boolean {
  let negate = false;
  let expr = opExpr;
  if (expr.startsWith('not.')) {
    negate = true;
    expr = expr.slice(4);
  }
  const dot = expr.indexOf('.');
  const op = expr.slice(0, dot);
  const val = expr.slice(dot + 1);
  const v = row[col];
  let ok: boolean;
  switch (op) {
    case 'eq':
      ok = v !== null && v !== undefined && cmp(v, unquote(val)) === 0;
      break;
    case 'neq':
      ok = v !== null && v !== undefined && cmp(v, unquote(val)) !== 0;
      break;
    case 'gt':
      ok = cmp(v, unquote(val)) > 0;
      break;
    case 'gte':
      ok = cmp(v, unquote(val)) >= 0;
      break;
    case 'lt':
      ok = cmp(v, unquote(val)) < 0;
      break;
    case 'lte':
      ok = cmp(v, unquote(val)) <= 0;
      break;
    case 'is':
      ok = val === 'null' ? v === null || v === undefined : val === 'true' ? v === true : val === 'false' ? v === false : false;
      break;
    case 'in': {
      const list = splitTop(val.replace(/^\(|\)$/g, '')).map(unquote);
      ok = v !== null && v !== undefined && list.some((x) => cmp(v, x) === 0);
      break;
    }
    case 'like':
      ok = typeof v === 'string' && likeToRe(unquote(val), '').test(v);
      break;
    case 'ilike':
      ok = typeof v === 'string' && likeToRe(unquote(val), 'i').test(v);
      break;
    case 'cs':
      ok = Array.isArray(v) && splitTop(val.replace(/^\{|\}$/g, '')).every((x) => (v as unknown[]).map(String).includes(unquote(x)));
      break;
    case 'ov':
      ok = Array.isArray(v) && splitTop(val.replace(/^\{|\}$/g, '')).some((x) => (v as unknown[]).map(String).includes(unquote(x)));
      break;
    default:
      throw new PgError(400, 'PGRST100', `"failed to parse filter (${opExpr})" (line 1, column 1)`);
  }
  return negate ? !ok : ok;
}

/** `a.eq.1` inside or=(…) / and=(…). */
function testLogic(row: Row, kind: 'or' | 'and', inner: string): boolean {
  const parts = splitTop(inner.replace(/^\(|\)$/g, ''));
  const results = parts.map((p) => {
    if (p.startsWith('or(')) return testLogic(row, 'or', p.slice(2));
    if (p.startsWith('and(')) return testLogic(row, 'and', p.slice(3));
    const dot = p.indexOf('.');
    return test1(row, p.slice(0, dot), p.slice(dot + 1));
  });
  return kind === 'or' ? results.some(Boolean) : results.every(Boolean);
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

function filterRows(rows: Row[], params: URLSearchParams): Row[] {
  return rows.filter((row) => {
    for (const [k, v] of params) {
      if (RESERVED.has(k)) continue;
      if (k === 'or' || k === 'and') {
        if (!testLogic(row, k, v)) return false;
        continue;
      }
      if (!test1(row, k, v)) return false;
    }
    return true;
  });
}

function orderRows(rows: Row[], order: string | null): Row[] {
  if (!order) return rows;
  const keys = order.split(',').map((o) => {
    const [col, dir = 'asc', nulls] = o.split('.');
    return { col, desc: dir === 'desc', nullsFirst: nulls === 'nullsfirst' };
  });
  return [...rows].sort((a, b) => {
    for (const k of keys) {
      const av = a[k.col];
      const bv = b[k.col];
      if (av === bv) continue;
      if (av === null || av === undefined) return k.nullsFirst ? -1 : 1;
      if (bv === null || bv === undefined) return k.nullsFirst ? 1 : -1;
      const c = cmp(av, String(bv));
      if (c !== 0 && !Number.isNaN(c)) return k.desc ? -c : c;
    }
    return 0;
  });
}

function project(row: Row, select: string | null): Row {
  if (!select || select.trim() === '*') return { ...row };
  const out: Row = {};
  for (const raw of splitTop(select)) {
    const c = raw.trim();
    if (!c || c.includes('(')) continue;
    if (c === '*') Object.assign(out, row);
    else {
      const [alias, col] = c.includes(':') ? c.split(':') : [c, c];
      out[alias] = row[col] ?? null;
    }
  }
  return out;
}

// ---------- Realtime ----------

interface Binding {
  id: number;
  event: string;
  schema: string;
  table: string;
  filter?: string;
}
interface Sub {
  conn: WsConn;
  topic: string;
  joinRef: string | null;
  bindings: Binding[];
}
const subs = new Set<Sub>();
let bindingSeq = 1;

function filterMatches(filter: string | undefined, row: Row): boolean {
  if (!filter) return true;
  const m = /^(\w+)=(\w+)\.(.*)$/.exec(filter);
  if (!m) return true;
  return test1(row, m[1], `${m[2]}.${m[3]}`);
}

function emit(table: string, type: 'INSERT' | 'UPDATE' | 'DELETE', record: Row, old?: Row) {
  if (!TABLES[table]?.realtime) return;
  for (const s of subs) {
    if (!s.conn.isOpen) {
      subs.delete(s);
      continue;
    }
    const ids = s.bindings
      .filter((b) => (b.table === table || b.table === '*') && (b.event === '*' || b.event.toUpperCase() === type) && filterMatches(b.filter, type === 'DELETE' ? (old ?? record) : record))
      .map((b) => b.id);
    if (!ids.length) continue;
    s.conn.send(
      JSON.stringify([
        null,
        null,
        s.topic,
        'postgres_changes',
        {
          ids,
          data: {
            schema: 'public',
            table,
            commit_timestamp: nowIso(),
            type,
            record: type === 'DELETE' ? {} : record,
            old_record: old ?? {},
            columns: Object.keys(record).map((name) => ({ name, type: 'text' })),
            errors: null,
          },
        },
      ]),
    );
  }
}

export function handleRealtimeUpgrade(req: IncomingMessage, socket: Duplex) {
  const conn = acceptWebSocket(req, socket);
  if (!conn) return;
  const mine = new Set<Sub>();
  conn.onMessage = (text) => {
    let msg: unknown;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!Array.isArray(msg)) return;
    const [joinRef, ref, topic, event, payload] = msg as [string | null, string | null, string, string, Record<string, unknown>];
    const reply = (response: object, status = 'ok') => conn.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status, response }]));
    if (topic === 'phoenix' && event === 'heartbeat') return reply({});
    if (event === 'phx_join') {
      const cfg = (payload?.config ?? {}) as { postgres_changes?: { event: string; schema: string; table: string; filter?: string }[] };
      const bindings = (cfg.postgres_changes ?? []).map((b) => ({ ...b, id: bindingSeq++ }));
      const sub: Sub = { conn, topic, joinRef, bindings };
      subs.add(sub);
      mine.add(sub);
      reply({ postgres_changes: bindings.map((b) => ({ id: b.id, event: b.event, schema: b.schema, table: b.table, ...(b.filter ? { filter: b.filter } : {}) })) });
      conn.send(JSON.stringify([null, null, topic, 'system', { channel: topic.replace(/^realtime:/, ''), extension: 'postgres_changes', message: 'Subscribed to PostgreSQL', status: 'ok' }]));
      return;
    }
    if (event === 'phx_leave') {
      for (const s of mine) if (s.topic === topic) {
        subs.delete(s);
        mine.delete(s);
      }
      return reply({});
    }
    if (event === 'access_token') return;
    return reply({});
  };
  conn.onClose = () => {
    for (const s of mine) subs.delete(s);
  };
}

// ---------- Table writes (shared by PostgREST, RPCs and the control API) ----------

function grant(ctx: Ctx, table: string, op: Op) {
  if (ctx.role === 'service_role') return;
  const g = TABLES[table].grants[ctx.role] ?? [];
  if (!g.includes(op)) {
    throw new PgError(ctx.role === 'anon' ? 401 : 403, '42501', `permission denied for table ${table}`);
  }
}

function checkColumns(ctx: Ctx, table: string, row: Row) {
  const missing = ctx.ns.missingColumns.get(table);
  if (!missing) return;
  for (const c of Object.keys(row)) {
    if (missing.has(c)) throw new PgError(400, 'PGRST204', `Could not find the '${c}' column of '${table}' in the schema cache`);
  }
}

function checkConstraints(table: string, row: Row) {
  const bad = TABLES[table].check?.(row);
  if (bad) {
    throw new PgError(400, '23514', `new row for relation "${table}" violates check constraint "${bad}"`);
  }
}

const sameKey = (a: Row, b: Row, cols: string[]) => cols.every((c) => String(a[c]) === String(b[c]));

function withDefaults(table: string, ctx: Ctx, row: Row): Row {
  const out: Row = { ...row };
  if (table === 'households') {
    out.id ??= randomUUID();
    out.created_at ??= stamp();
  }
  if (table === 'ai_calls') {
    out.id = ++ctx.ns.aiSeq;
    out.created_at ??= stamp();
  }
  if (table === 'admin_activity') {
    out.id = ++ctx.ns.activitySeq;
    out.at ??= stamp();
    out.detail ??= {};
  }
  if (table === 'plan_grants') {
    out.note ??= '';
    out.updated_at ??= stamp();
  }
  if (TABLES[table].touch) {
    for (const k of ['deleted']) out[k] ??= false;
    if (table === 'recipes' || table === 'bookmarks') {
      /* primary key includes household_id */
    }
  }
  if (table === 'household_people') {
    out.allergies ??= [];
    out.dislikes ??= [];
    out.portion ??= 'child';
    out.mild ??= false;
  }
  if (table === 'shopping') {
    out.reason ??= '';
    out.checked ??= false;
    out.added_at ??= stamp();
  }
  if (table === 'billing_customers' || table === 'user_plans' || table === 'referral_rewards') out.updated_at ??= stamp();
  return out;
}

/**
 * The server's settings and account-switch caches: this process's copy, and the Netlify
 * functions' (they're loaded as ES modules with their own copy; caches.mts). The module is
 * loaded once, so after the first time this is done before the next request is read.
 */
function clearServerCaches() {
  clearSettingsCache();
  void import('./caches.mts').then((m) => m.clearFunctionCaches());
}

/** 0016's app_settings_log / plan_limits_log triggers. */
function auditWrite(ctx: Ctx, table: string, before: Row | undefined, after: Row) {
  // The server keeps app_settings for a minute; tests shouldn't wait for that.
  if (table === 'app_settings') clearServerCaches();
  if (ctx.ns.missingTables.has('admin_activity')) return;
  const log = (detail: Row) =>
    insertRows(svc(ctx.ns), 'admin_activity', [{ actor_id: ctx.uid, action: table === 'app_settings' ? 'setting' : 'plan_limit', target_user: null, detail }]);
  if (table === 'app_settings') {
    if (before && JSON.stringify(before.value) === JSON.stringify(after.value)) return;
    log({ key: after.key, old: before ? (before.value ?? null) : null, new: after.value ?? null });
  } else if (table === 'plan_limits') {
    if (before && before.daily_limit === after.daily_limit) return;
    log({ plan: after.plan, kind: after.kind, period: after.period ?? 'day', old: before ? before.daily_limit : null, new: after.daily_limit });
  }
}

function touch(table: string, ctx: Ctx, row: Row) {
  if (TABLES[table].touch) {
    row.updated_at = stamp();
    row.updated_by = ctx.uid;
  }
}

export function insertRows(
  ctx: Ctx,
  table: string,
  incoming: Row[],
  opts: { onConflict?: string[]; resolution?: 'merge' | 'ignore'; columns?: string[] } = {},
): Row[] {
  grant(ctx, table, 'insert');
  const def = TABLES[table];
  const rows = ctx.ns.rows(table);
  const out: Row[] = [];
  for (const raw of incoming) {
    checkColumns(ctx, table, raw);
    const conflictCols = opts.onConflict ?? def.pk;
    const existing = rows.find((r) => sameKey(r, raw, conflictCols));
    if (existing && opts.resolution) {
      if (opts.resolution === 'ignore') continue;
      if (ctx.role !== 'service_role') {
        grant(ctx, table, 'update');
        if (!(def.read?.(ctx, existing) ?? false) || !(def.write?.(ctx, existing) ?? false)) {
          throw new PgError(403, '42501', `new row violates row-level security policy (USING expression) for table "${table}"`);
        }
      }
      const before = { ...existing };
      const next = { ...existing, ...raw };
      touch(table, ctx, next);
      checkConstraints(table, next);
      if (ctx.role !== 'service_role' && !(def.write?.(ctx, next) ?? false)) {
        throw new PgError(403, '42501', `new row violates row-level security policy for table "${table}"`);
      }
      Object.assign(existing, next);
      out.push(existing);
      emit(table, 'UPDATE', { ...existing }, before);
      auditWrite(ctx, table, before, existing);
      continue;
    }
    if (existing) {
      throw new PgError(409, '23505', `duplicate key value violates unique constraint "${table}_pkey"`, `Key (${conflictCols.join(', ')})=(${conflictCols.map((c) => String(raw[c])).join(', ')}) already exists.`);
    }
    const row = withDefaults(table, ctx, raw);
    touch(table, ctx, row);
    checkConstraints(table, row);
    for (const u of def.unique ?? []) {
      if (rows.some((r) => sameKey(r, row, u))) {
        throw new PgError(409, '23505', `duplicate key value violates unique constraint "${table}_${u.join('_')}_key"`, `Key (${u.join(', ')}) already exists.`);
      }
    }
    if (ctx.role !== 'service_role' && !(def.write?.(ctx, row) ?? false)) {
      throw new PgError(403, '42501', `new row violates row-level security policy for table "${table}"`);
    }
    if (table === 'plan_limits') row.period ??= 'day';
    rows.push(row);
    out.push(row);
    emit(table, 'INSERT', { ...row });
    auditWrite(ctx, table, undefined, row);
  }
  return out;
}

function updateRows(ctx: Ctx, table: string, params: URLSearchParams, patch: Row): Row[] {
  grant(ctx, table, 'update');
  checkColumns(ctx, table, patch);
  const def = TABLES[table];
  const all = ctx.ns.rows(table);
  const visible = ctx.role === 'service_role' ? all : all.filter((r) => (def.read?.(ctx, r) ?? false) && (def.write?.(ctx, r) ?? false));
  const hit = filterRows(visible, params);
  for (const r of hit) {
    const before = { ...r };
    const next = { ...r, ...patch };
    touch(table, ctx, next);
    checkConstraints(table, next);
    if (ctx.role !== 'service_role' && !(def.write?.(ctx, next) ?? false)) {
      throw new PgError(403, '42501', `new row violates row-level security policy for table "${table}"`);
    }
    Object.assign(r, next);
    emit(table, 'UPDATE', { ...r }, before);
    auditWrite(ctx, table, before, r);
  }
  return hit;
}

function deleteRows(ctx: Ctx, table: string, params: URLSearchParams): Row[] {
  grant(ctx, table, 'delete');
  const def = TABLES[table];
  const all = ctx.ns.rows(table);
  const visible = ctx.role === 'service_role' ? all : all.filter((r) => def.read?.(ctx, r) ?? false);
  const hit = filterRows(visible, params);
  ctx.ns.tables.set(
    table,
    all.filter((r) => !hit.includes(r)),
  );
  for (const r of hit) emit(table, 'DELETE', {}, r);
  return hit;
}

// ---------- RPCs (as in supabase/migrations) ----------

const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const HOUSEHOLD_TABLES = ['items', 'shopping', 'recipes', 'waste_log', 'bookmarks', 'household_people', 'meal_plan_cooks', 'meal_plan_daytime_cooks', 'prices', 'meals_out'];

function raise(message: string, code = 'P0001', status = 400): never {
  throw new PgError(status, code, message);
}

function needUser(ctx: Ctx): string {
  if (!ctx.uid) raise('Sign in first');
  return ctx.uid;
}

function serviceOnly(ctx: Ctx, fn: string) {
  if (ctx.role !== 'service_role') throw new PgError(ctx.role === 'anon' ? 401 : 403, '42501', `permission denied for function ${fn}`);
}

const svc = (n: Ns): Ctx => ({ ns: n, role: 'service_role', uid: null });
const trimOrEmpty = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function planStatus(n: Ns, user: string) {
  const live = (r: Row) => r.paid_until === null || r.paid_until === undefined || isoToMicros(String(r.paid_until)) > Date.now() * 1000;
  const ownPlan = n.rows('user_plans').find((r) => r.user_id === user && (r.plan === 'paid' || r.plan === 'family') && live(r));
  if (ownPlan) {
    return { plan: ownPlan.plan, source: 'own', pool: user, payer: ownPlan.plan === 'family' ? user : null, max_people: 6 };
  }
  const me = n.rows('household_members').find((m) => m.user_id === user);
  if (me) {
    const members = n
      .rows('household_members')
      .filter((m) => m.household_id === me.household_id)
      .sort((a, b) => cmp(a.joined_at, String(b.joined_at)) || String(a.user_id).localeCompare(String(b.user_id)));
    const payer = members.find((m) => n.rows('user_plans').some((p) => p.user_id === m.user_id && p.plan === 'family' && live(p)));
    if (payer) {
      const place = members.filter(
        (o) => o.user_id !== payer.user_id && (cmp(o.joined_at, String(me.joined_at)) < 0 || (cmp(o.joined_at, String(me.joined_at)) === 0 && String(o.user_id) <= user)),
      ).length;
      if (place <= 5) return { plan: 'family', source: 'household', pool: payer.user_id, payer: payer.user_id, max_people: 6 };
    }
  }
  if (!n.missingTables.has('plan_grants') && n.rows('plan_grants').some((g) => g.user_id === user && isoToMicros(String(g.paid_until)) > Date.now() * 1000)) {
    return { plan: 'paid', source: 'gift', pool: user, payer: null, max_people: 6 };
  }
  if (n.rows('referral_rewards').some((r) => r.user_id === user && isoToMicros(String(r.bonus_until)) > Date.now() * 1000)) {
    return { plan: 'paid', source: 'invite', pool: user, payer: null, max_people: 6 };
  }
  return { plan: 'free', source: 'none', pool: user, payer: null, max_people: 6 };
}

const utcDay = () => new Date().toISOString().slice(0, 10);
const periodStart = (p: unknown) => (p === 'month' ? `${utcDay().slice(0, 7)}-01` : utcDay());

function useQuota(n: Ns, user: string, kind: string, amount: number) {
  const st = planStatus(n, user);
  const lim = n.rows('plan_limits').find((l) => l.plan === st.plan && l.kind === kind);
  if (!lim) raise(`Unknown quota kind: ${kind}`, '22023');
  const limit = Number(lim.daily_limit);
  const period = String(lim.period ?? 'day');
  const day = periodStart(period);
  const pool = String(st.pool);
  const rows = n.rows('usage_daily');
  let row = rows.find((r) => r.user_id === pool && r.day === day && r.kind === kind);
  const result = (allowed: boolean) => ({ allowed, plan: st.plan, kind, used: Number(row?.used ?? 0), limit, period, shared: st.plan === 'family' });
  if (amount > 0) {
    if (amount <= limit) {
      if (!row) {
        row = { user_id: pool, day, kind, used: amount };
        rows.push(row);
        return result(true);
      }
      if (Number(row.used) + amount <= limit) {
        row.used = Number(row.used) + amount;
        return result(true);
      }
    }
    return result(false);
  }
  if (amount < 0 && row) row.used = Math.max(0, Number(row.used) + amount);
  return result(true);
}

function myPlan(n: Ns, user: string) {
  const st = planStatus(n, user);
  const pool = String(st.pool);
  const usage = n
    .rows('plan_limits')
    .filter((l) => l.plan === st.plan)
    .sort((a, b) => String(a.kind).localeCompare(String(b.kind)))
    .map((l) => ({
      kind: l.kind,
      period: l.period,
      limit: l.daily_limit,
      used: Number(n.rows('usage_daily').find((u) => u.user_id === pool && u.kind === l.kind && u.day === periodStart(l.period))?.used ?? 0),
    }));
  const out: Row = { plan: st.plan, source: st.source, usage };
  if (st.plan === 'family') {
    const payer = String(st.payer);
    const payerRow = n.rows('household_members').find((m) => m.user_id === payer);
    const people = payerRow ? n.rows('household_members').filter((m) => m.household_id === payerRow.household_id).length : 0;
    out.family = {
      payer_name: payerRow && payerRow.display_name ? payerRow.display_name : null,
      is_payer: payer === user,
      people: Math.min(Math.max(people, 1), 6),
      max_people: 6,
    };
  }
  return out;
}

function redeemReferral(n: Ns, args: Row) {
  const invitee = String(args.p_invitee);
  const code = String(args.p_code ?? '').trim().toLowerCase();
  const bonusDays = Math.max(Number(args.p_bonus_days ?? 7), 0);
  const maxPerYear = Number(args.p_max_per_year ?? 10);
  const maxAge = Number(args.p_max_account_age_days ?? 7);
  const prev = n.rows('referral_redemptions').find((r) => r.invitee_id === invitee);
  if (prev) return { status: prev.code === code ? 'already_redeemed' : 'used_another' };
  const owner = n.rows('referral_codes').find((r) => r.code === code);
  if (!owner) return { status: 'unknown_code' };
  const referrer = String(owner.user_id);
  if (referrer === invitee) return { status: 'own_code' };
  const u = n.users.get(invitee);
  if (!u) return { status: 'unknown_user' };
  if (Date.parse(u.created_at) < Date.now() - maxAge * 86_400_000) return { status: 'account_too_old' };
  if (!u.email_confirmed_at) return { status: 'email_unconfirmed' };
  const yearAgo = Date.now() - 365 * 86_400_000;
  const rewarded = n.rows('referral_redemptions').filter((r) => r.referrer_id === referrer && r.referrer_rewarded && Date.parse(String(r.redeemed_at)) > yearAgo).length;
  const rewardReferrer = rewarded < maxPerYear;
  n.rows('referral_redemptions').push({ invitee_id: invitee, referrer_id: referrer, code, referrer_rewarded: rewardReferrer, redeemed_at: nowIso() });
  const addWeek = (userId: string) => {
    const rows = n.rows('referral_rewards');
    const r = rows.find((x) => x.user_id === userId);
    const from = r ? Math.max(Date.parse(String(r.bonus_until)), Date.now()) : Date.now();
    const until = new Date(from + bonusDays * 86_400_000).toISOString();
    if (r) {
      r.bonus_until = until;
      r.weeks = Number(r.weeks) + 1;
      r.updated_at = stamp();
    } else rows.push({ user_id: userId, bonus_until: until, weeks: 1, updated_at: stamp() });
    return until;
  };
  const until = addWeek(invitee);
  if (rewardReferrer) addWeek(referrer);
  return { status: 'redeemed', bonus_until: until, referrer_rewarded: rewardReferrer };
}

function newInviteCode(n: Ns): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < 6; i++) code += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
    if (!n.rows('households').some((h) => h.invite_code === code)) return code;
  }
}

// ---------- 0016 admin controls ----------

const NOT_ADMIN_MSG = "Only the app's admin can do this.";
function adminGuard(ctx: Ctx) {
  if (!isAdminUid(ctx.ns, ctx.uid)) throw new PgError(ctx.role === 'anon' ? 401 : 403, '42501', NOT_ADMIN_MSG);
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function asUuid(v: unknown): string {
  const t = String(v ?? '');
  if (!UUID_RE.test(t)) throw new PgError(400, '22P02', `invalid input syntax for type uuid: "${t}"`);
  return t.toLowerCase();
}
const paidReason = (n: Ns, user: string) =>
  ({ own: 'plan', household: 'household', gift: 'gift', invite: 'invite' } as Record<string, string>)[planStatus(n, user).source] ?? null;
const emailOf = (n: Ns, id: unknown) => (typeof id === 'string' ? (n.users.get(id)?.email ?? null) : null);

function adminLog(ctx: Ctx, action: string, target: string | null, detail: Row) {
  insertRows(svc(ctx.ns), 'admin_activity', [{ actor_id: ctx.uid, action, target_user: target, detail }]);
}

function adminFindUsers(n: Ns, query: unknown) {
  const q = String(query ?? '').trim().toLowerCase();
  const hits = [...n.users.values()]
    .filter((u) => q === '' || u.id === q || u.email.toLowerCase().includes(q))
    .map((u) => ({ u, exact: u.email.toLowerCase() === q }))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || cmp(b.u.created_at, a.u.created_at))
    .slice(0, 25);
  return hits.map(({ u }) => ({
    id: u.id,
    email: u.email,
    created_at: u.created_at,
    last_sign_in_at: u.last_sign_in_at,
    paid_reason: paidReason(n, u.id),
    plan: planStatus(n, u.id).plan,
  }));
}

function adminUserDetail(n: Ns, id: string) {
  const u = n.users.get(id);
  if (!u) return null;
  const st = planStatus(n, id);
  const pool = String(st.pool);
  const day = utcDay();
  const usage = n
    .rows('plan_limits')
    .filter((l) => l.plan === st.plan)
    .sort((a, b) => String(a.kind).localeCompare(String(b.kind)))
    .map((l) => {
      const start = periodStart(l.period);
      const find = (kind: string) => Number(n.rows('usage_daily').find((d) => d.user_id === pool && d.kind === kind && d.day === start)?.used ?? 0);
      return { kind: l.kind, period: l.period, limit: l.daily_limit, used: find(String(l.kind)), reset: find(`${l.kind}_reset`) };
    });
  const pick = (r: Row | undefined, cols: string[]) => (r ? Object.fromEntries(cols.map((c) => [c, r[c] ?? null])) : null);
  const plan = n.rows('user_plans').find((r) => r.user_id === id);
  const billing = n.rows('billing_customers').find((r) => r.user_id === id);
  const gift = n.rows('plan_grants').find((r) => r.user_id === id);
  const reward = n.rows('referral_rewards').find((r) => r.user_id === id);
  const invitedBy = n.rows('referral_redemptions').find((r) => r.invitee_id === id);
  const me = n.rows('household_members').find((m) => m.user_id === id);
  const h = me ? n.rows('households').find((x) => x.id === me.household_id) : undefined;
  const usageToday = n
    .rows('usage_daily')
    .filter((d) => d.user_id === id && d.day === day)
    .sort((a, b) => String(a.kind).localeCompare(String(b.kind)))
    .map((d) => ({ kind: d.kind, used: d.used }));
  const dayMs = Date.parse(`${day}T00:00:00Z`);
  const ai30 = n
    .rows('usage_daily')
    .filter((d) => d.user_id === id && (d.kind === 'ai' || d.kind === 'ai_reset') && Date.parse(`${d.day}T00:00:00Z`) > dayMs - 30 * 86_400_000)
    .reduce((t, d) => t + Number(d.used), 0);
  const activeDays = n
    .rows('usage_daily')
    .filter((d) => d.user_id === id && Number(d.used) > 0)
    .map((d) => String(d.day))
    .sort();
  return {
    id: u.id,
    email: u.email,
    created_at: u.created_at,
    last_sign_in_at: u.last_sign_in_at,
    email_confirmed_at: u.email_confirmed_at,
    is_admin: isAdminUid(n, id),
    paid_reason: paidReason(n, id),
    plan_status: { ...st, payer_email: emailOf(n, st.payer) },
    usage,
    plan: pick(plan, ['plan', 'paid_until', 'updated_at']),
    billing: pick(billing, ['stripe_customer_id', 'stripe_subscription_id', 'subscription_status', 'cancel_at_period_end', 'current_period_end', 'updated_at']),
    gift: gift ? { paid_until: gift.paid_until, note: gift.note ?? '', updated_at: gift.updated_at, granted_by_email: emailOf(n, gift.granted_by) } : null,
    invite: {
      code: n.rows('referral_codes').find((r) => r.user_id === id)?.code ?? null,
      bonus_until: reward?.bonus_until ?? null,
      weeks: Number(reward?.weeks ?? 0),
      friends_joined: n.rows('referral_redemptions').filter((r) => r.referrer_id === id).length,
      invited_by: invitedBy ? { email: emailOf(n, invitedBy.referrer_id), redeemed_at: invitedBy.redeemed_at } : null,
    },
    usage_today: usageToday,
    ai_last_30_days: ai30,
    last_active_day: activeDays.length ? activeDays[activeDays.length - 1] : null,
    household:
      me && h
        ? {
            id: h.id,
            name: h.name,
            created_at: h.created_at,
            created_it: h.created_by === id,
            members: n
              .rows('household_members')
              .filter((m) => m.household_id === h.id)
              .sort((a, b) => cmp(a.joined_at, String(b.joined_at)))
              .map((m) => ({ user_id: m.user_id, email: emailOf(n, m.user_id), display_name: m.display_name, joined_at: m.joined_at })),
          }
        : null,
    activity: n
      .rows('admin_activity')
      .filter((a) => a.target_user === id)
      .sort((a, b) => Number(b.id) - Number(a.id))
      .slice(0, 20)
      .map((a) => ({ id: a.id, at: a.at, action: a.action, detail: a.detail, actor_email: emailOf(n, a.actor_id) })),
  };
}

function adminGiftPaid(ctx: Ctx, args: Row) {
  const n = ctx.ns;
  const days = args.p_days;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 3650) raise('Pick from 1 to 3650 days.', '22023');
  const user = asUuid(args.p_user);
  if (!n.users.has(user)) raise("There's no account with that id.", '22023');
  const note = [...String(args.p_note ?? '').trim()].slice(0, 200).join('');
  const rows = n.rows('plan_grants');
  const g = rows.find((r) => r.user_id === user);
  const old = g ? Date.parse(String(g.paid_until)) : undefined;
  const next = new Date(Math.max(old ?? Date.now(), Date.now()) + days * 86_400_000).toISOString();
  if (g) {
    g.paid_until = next;
    if (note !== '') g.note = note;
    g.granted_by = ctx.uid;
    g.updated_at = stamp();
  } else rows.push({ user_id: user, paid_until: next, note, granted_by: ctx.uid, updated_at: stamp() });
  adminLog(ctx, 'gift_paid', user, { days, note, old_until: g ? new Date(old!).toISOString() : null, new_until: next });
  return { paid_until: next };
}

function adminEnd(ctx: Ctx, table: 'plan_grants' | 'referral_rewards', args: Row) {
  const n = ctx.ns;
  const user = asUuid(args.p_user);
  const col = table === 'plan_grants' ? 'paid_until' : 'bonus_until';
  const r = n.rows(table).find((x) => x.user_id === user && Date.parse(String(x[col])) > Date.now());
  if (!r) return { ended: false };
  const old = r[col];
  r[col] = nowIso();
  r.updated_at = stamp();
  if (table === 'plan_grants') r.granted_by = ctx.uid;
  adminLog(ctx, table === 'plan_grants' ? 'end_gift' : 'end_invite_time', user, { old_until: old });
  return { ended: true };
}

function adminResetUsage(ctx: Ctx, args: Row) {
  const n = ctx.ns;
  const user = asUuid(args.p_user);
  const kind = args.p_kind == null ? null : String(args.p_kind);
  const pool = String(planStatus(n, user).pool ?? user);
  const starts = new Map<string, string>();
  for (const l of [...n.rows('plan_limits')].sort((a, b) => String(a.plan).localeCompare(String(b.plan)))) {
    if (!starts.has(String(l.kind))) starts.set(String(l.kind), periodStart(l.period));
  }
  const cleared: { kind: string; used: number }[] = [];
  const rows = n.rows('usage_daily');
  for (const d of [...rows]) {
    const k = String(d.kind);
    if (d.user_id !== pool || starts.get(k) !== d.day || !(Number(d.used) > 0) || (kind !== null && k !== kind)) continue;
    n.tables.set('usage_daily', n.rows('usage_daily').filter((x) => x !== d));
    const r = n.rows('usage_daily').find((x) => x.user_id === pool && x.day === d.day && x.kind === `${k}_reset`);
    if (r) r.used = Number(r.used) + Number(d.used);
    else n.rows('usage_daily').push({ user_id: pool, day: d.day, kind: `${k}_reset`, used: Number(d.used) });
    cleared.push({ kind: k, used: Number(d.used) });
  }
  adminLog(ctx, 'reset_usage', user, { kind, cleared, ...(pool !== user ? { household: true } : {}) });
  return { cleared, pool };
}

function adminActivityLog(n: Ns, args: Row) {
  const limit = Math.max(1, Math.min(Number(args.p_limit ?? 50) || 50, 200));
  const before = args.p_before == null ? null : Number(args.p_before);
  return n
    .rows('admin_activity')
    .filter((a) => before === null || Number(a.id) < before)
    .sort((a, b) => Number(b.id) - Number(a.id))
    .slice(0, limit)
    .map((a) => ({
      id: a.id,
      at: a.at,
      action: a.action,
      detail: a.detail,
      target_user: a.target_user,
      target_email: emailOf(n, a.target_user),
      actor_id: a.actor_id,
      actor_email: emailOf(n, a.actor_id),
    }));
}

// ---------- Feature counts (0018) and account switches (0019) ----------

const COUNTED_FEATURES = ['active', 'meal_dessert', 'sweet_card_seen', 'sweet_card_tap', 'week_treat', 'prep_treat', 'cooked', 'cooked_dessert'];

function countFeature(ctx: Ctx, feature: unknown) {
  if (ctx.role === 'anon') throw new PgError(401, '42501', 'permission denied for function count_feature');
  const uid = ctx.uid;
  if (!uid) return;
  if (typeof feature !== 'string' || !COUNTED_FEATURES.includes(feature)) raise(`Unknown feature: ${feature}`, '22023');
  const day = utcDay();
  const row = ctx.ns.rows('feature_use').find((r) => r.user_id === uid && r.day === day && r.feature === feature);
  if (!row) insertRows(svc(ctx.ns), 'feature_use', [{ user_id: uid, day, feature, used: 1 }]);
  else if (Number(row.used) < 500) row.used = Number(row.used) + 1;
}

// ---------- What people look for (0025) ----------

const INTEREST_SECRET = randomBytes(32);

/** count_interest(): a clean term, once per person (by keyed hash), 30 a day per person. */
function countInterest(ctx: Ctx, args: Row) {
  if (ctx.role === 'anon') throw new PgError(401, '42501', 'permission denied for function count_interest');
  const uid = ctx.uid;
  if (!uid) return;
  const kind = args.p_kind;
  if (typeof kind !== 'string' || !(INTEREST_KINDS as readonly string[]).includes(kind)) raise(`Unknown kind: ${kind}`, '22023');
  const term = args.p_term;
  // The migration's rules: the term must already be clean (domain/interest).
  if (typeof term !== 'string' || interestTerm(kind as InterestKind, term) !== term) return;
  const day = utcDay();
  const hash = (what: string) => createHmac('sha256', INTEREST_SECRET).update(what).digest('hex');
  const quota = ctx.ns.rows('interest_quota');
  const who = hash(`quota:${uid}:${day}`);
  const q = quota.find((r) => r.who === who && r.day === day);
  if (q && Number(q.used) >= 30) return;
  if (q) q.used = Number(q.used) + 1;
  else quota.push({ who, day, used: 1 });
  const asker = hash(`term:${uid}:${kind}:${term}`);
  const rows = ctx.ns.rows('interest_terms');
  const row = rows.find((r) => r.kind === kind && r.term === term && r.asker === asker);
  if (row) {
    row.last_day = day;
    row.asks = Math.min(Number(row.asks) + 1, 1000);
  } else rows.push({ kind, term, asker, first_day: day, last_day: day, asks: 1 });
}

/** interest_counts(): terms 3+ different people asked for in the last p_days days. */
function interestCounts(n: Ns, args: Row) {
  const days = Math.min(Math.max(Number(args.p_days) || 30, 1), 180);
  const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const groups = new Map<string, { kind: string; term: string; people: number; asks: number }>();
  for (const r of n.rows('interest_terms')) {
    if (String(r.last_day) < from) continue;
    const key = `${r.kind}\u0000${r.term}`;
    const g = groups.get(key) ?? { kind: String(r.kind), term: String(r.term), people: 0, asks: 0 };
    g.people += 1;
    g.asks += Number(r.asks);
    groups.set(key, g);
  }
  return [...groups.values()]
    .filter((g) => g.people >= 3)
    .sort((a, b) => a.kind.localeCompare(b.kind) || b.people - a.people || b.asks - a.asks || a.term.localeCompare(b.term));
}

/** account_flags_of(): admins are testers. */
function accountFlagsOf(n: Ns, user: string | null) {
  const f = n.rows('account_flags').find((r) => r.user_id === user);
  return { tester: f?.tester === true || isAdminUid(n, user), ai_blocked: f?.ai_blocked === true };
}

/** Postgres trim() takes spaces only; left(…, 200) counts characters. */
const pgNote = (v: unknown) => [...String(v ?? '').replace(/^ +| +$/g, '')].slice(0, 200).join('');

function adminAccountFlags(n: Ns, user: string) {
  const f = n.rows('account_flags').find((r) => r.user_id === user);
  return {
    tester: f?.tester === true,
    ai_blocked: f?.ai_blocked === true,
    note: f ? String(f.note ?? '') : '',
    updated_at: f?.updated_at ?? null,
    updated_by_email: f ? emailOf(n, f.updated_by) : null,
  };
}

function adminSetAccountFlags(ctx: Ctx, args: Row) {
  const n = ctx.ns;
  const user = asUuid(args.p_user);
  if (!n.users.has(user)) raise("There's no account with that id.", '22023');
  const tester = typeof args.p_tester === 'boolean' ? args.p_tester : null;
  const blocked = typeof args.p_ai_blocked === 'boolean' ? args.p_ai_blocked : null;
  const note = args.p_note == null ? null : pgNote(args.p_note);
  if (blocked === true && isAdminUid(n, user)) raise("That's an admin account, so it can't be blocked from AI.", '22023');
  const old = n.rows('account_flags').find((r) => r.user_id === user);
  const was = { tester: old?.tester === true, blocked: old?.ai_blocked === true };
  const next = {
    user_id: user,
    tester: tester ?? (old ? old.tester === true : false),
    ai_blocked: blocked ?? (old ? old.ai_blocked === true : false),
    note: note ?? (old ? String(old.note ?? '') : ''),
    updated_at: stamp(),
    updated_by: ctx.uid,
  };
  if (old) Object.assign(old, next);
  else insertRows(svc(n), 'account_flags', [next]);
  clearServerCaches();
  if (was.tester !== next.tester) adminLog(ctx, next.tester ? 'tester_on' : 'tester_off', user, {});
  if (was.blocked !== next.ai_blocked) {
    adminLog(ctx, next.ai_blocked ? 'ai_block' : 'ai_unblock', user, next.ai_blocked && next.note !== '' ? { note: next.note } : {});
  }
  return { tester: next.tester, ai_blocked: next.ai_blocked, note: next.note };
}

function adminTesters(n: Ns) {
  return n
    .rows('account_flags')
    .filter((f) => f.tester === true && n.users.has(String(f.user_id)))
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
    .slice(0, 200)
    .map((f) => ({ id: f.user_id, email: emailOf(n, f.user_id), since: f.updated_at }));
}

/** delete_account_prepare(): the database half of Admin → Delete account. */
function deleteAccountPrepare(n: Ns, p: unknown) {
  if (p == null) raise('Which account?', '22023');
  const user = asUuid(p);
  if (isAdminUid(n, user)) raise("That's an admin account. Remove it from app_admins in the SQL Editor first.", '42501', 403);
  if (!n.users.has(user)) return { found: false };
  const mine = n.rows('household_members').find((m) => m.user_id === user);
  let left = 0;
  let removed = false;
  if (mine) {
    const hid = String(mine.household_id);
    deleteRows(svc(n), 'household_members', new URLSearchParams({ user_id: `eq.${user}` }));
    left = n.rows('household_members').filter((m) => m.household_id === hid).length;
    if (left === 0) {
      for (const t of HOUSEHOLD_TABLES) n.tables.set(t, n.rows(t).filter((r) => r.household_id !== hid));
      n.tables.set('households', n.rows('households').filter((r) => r.id !== hid));
      removed = true;
    } else {
      const today = utcDay();
      for (const t of ['meal_plan_cooks', 'meal_plan_daytime_cooks']) {
        for (const r of n.rows(t)) {
          if (r.household_id === hid && r.cook_kind === 'member' && r.cook_id === user && String(r.plan_date) >= today && !r.deleted) {
            const before = { ...r };
            r.deleted = true;
            emit(t, 'UPDATE', { ...r }, before);
          }
        }
      }
    }
  }
  return { found: true, household_left: !!mine, household_removed: removed, members_left: left };
}

function rpc(ctx: Ctx, fn: string, args: Row): { status: number; body?: unknown } {
  const n = ctx.ns;
  if (n.missingFunctions.has(fn)) {
    throw new PgError(404, 'PGRST202', `Could not find the function public.${fn} without parameters in the schema cache`, null, 'Perhaps you meant to call the function public.is_admin');
  }
  switch (fn) {
    case 'is_admin':
      return { status: 200, body: isAdminUid(n, ctx.uid) };
    case 'create_household': {
      const uid = needUser(ctx);
      if (n.rows('household_members').some((m) => m.user_id === uid)) raise('You are already in a household. Leave it first.');
      const name = trimOrEmpty(args.p_name) || 'Our kitchen';
      const h = insertRows(svc(n), 'households', [{ name, invite_code: newInviteCode(n), created_by: uid }])[0];
      insertRows(svc(n), 'household_members', [
        { household_id: h.id, user_id: uid, display_name: trimOrEmpty(args.p_display_name), allergies: [], dislikes: [], portion: 'adult', mild: false, joined_at: stamp() },
      ]);
      return { status: 200, body: h };
    }
    case 'join_household': {
      const uid = needUser(ctx);
      const code = String(args.p_code ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const h = n.rows('households').find((x) => x.invite_code === code);
      if (!h) raise('No household with that code');
      if (n.rows('household_members').some((m) => m.user_id === uid && m.household_id !== h.id)) raise('You are already in a household. Leave it first.');
      if (!n.rows('household_members').some((m) => m.user_id === uid && m.household_id === h.id)) {
        insertRows(svc(n), 'household_members', [
          { household_id: h.id, user_id: uid, display_name: trimOrEmpty(args.p_display_name), allergies: [], dislikes: [], portion: 'adult', mild: false, joined_at: stamp() },
        ]);
      }
      return { status: 200, body: h };
    }
    case 'leave_household': {
      const uid = ctx.uid;
      const mine = n.rows('household_members').find((m) => m.user_id === uid);
      if (mine) {
        deleteRows(svc(n), 'household_members', new URLSearchParams({ user_id: `eq.${uid}` }));
        const hid = String(mine.household_id);
        if (!n.rows('household_members').some((m) => m.household_id === hid)) {
          for (const t of HOUSEHOLD_TABLES) n.tables.set(t, n.rows(t).filter((r) => r.household_id !== hid));
          n.tables.set('households', n.rows('households').filter((r) => r.id !== hid));
        }
      }
      return { status: 204 };
    }
    case 'update_my_member': {
      const uid = ctx.uid;
      const m = n.rows('household_members').find((x) => x.user_id === uid);
      if (m) {
        const before = { ...m };
        m.display_name = [...trimOrEmpty(args.p_display_name)].slice(0, 40).join('');
        m.allergies = Array.isArray(args.p_allergies) ? args.p_allergies : [];
        emit('household_members', 'UPDATE', { ...m }, before);
      }
      return { status: 204 };
    }
    case 'update_my_member_prefs': {
      if (n.missingColumns.get('household_members')?.has('dislikes')) {
        throw new PgError(404, 'PGRST202', 'Could not find the function public.update_my_member_prefs(p_dislikes, p_mild, p_portion) in the schema cache');
      }
      const m = n.rows('household_members').find((x) => x.user_id === ctx.uid);
      if (m) {
        const before = { ...m };
        m.dislikes = Array.isArray(args.p_dislikes) ? args.p_dislikes : [];
        m.portion = PORTION_SIZES.includes(String(args.p_portion)) ? args.p_portion : 'adult';
        m.mild = !!args.p_mild;
        emit('household_members', 'UPDATE', { ...m }, before);
      }
      return { status: 204 };
    }
    case 'my_plan': {
      if (!ctx.uid) throw new PgError(401, '42501', 'Sign in first');
      return { status: 200, body: myPlan(n, ctx.uid) };
    }
    case 'use_quota':
      serviceOnly(ctx, fn);
      return { status: 200, body: useQuota(n, String(args.p_user), String(args.p_kind), Number(args.p_amount ?? 1)) };
    case 'plan_status':
      serviceOnly(ctx, fn);
      return { status: 200, body: planStatus(n, String(args.p_user)) };
    case 'redeem_referral':
      serviceOnly(ctx, fn);
      return { status: 200, body: redeemReferral(n, args) };
    case 'paid_reason':
      serviceOnly(ctx, fn);
      return { status: 200, body: paidReason(n, String(args.p_user)) };
    case 'ai_requests_today': {
      serviceOnly(ctx, fn);
      const day = utcDay();
      const used = n.rows('usage_daily').filter((u) => u.day === day && (u.kind === 'ai' || u.kind === 'ai_reset'));
      return { status: 200, body: used.reduce((t, u) => t + Number(u.used), 0) };
    }
    case 'ai_spend_today': {
      serviceOnly(ctx, fn);
      const start = Date.parse(`${utcDay()}T00:00:00Z`) * 1000;
      const calls = n.rows('ai_calls').filter((c) => isoToMicros(String(c.created_at)) >= start);
      return { status: 200, body: calls.reduce((t, c) => t + Number(c.cost_usd ?? 0), 0) };
    }
    case 'admin_find_users':
      adminGuard(ctx);
      return { status: 200, body: adminFindUsers(n, args.p_query) };
    case 'admin_user_detail':
      adminGuard(ctx);
      return { status: 200, body: adminUserDetail(n, asUuid(args.p_user)) };
    case 'admin_gift_paid':
      adminGuard(ctx);
      return { status: 200, body: adminGiftPaid(ctx, args) };
    case 'admin_end_gift':
      adminGuard(ctx);
      return { status: 200, body: adminEnd(ctx, 'plan_grants', args) };
    case 'admin_end_invite_time':
      adminGuard(ctx);
      return { status: 200, body: adminEnd(ctx, 'referral_rewards', args) };
    case 'admin_reset_usage':
      adminGuard(ctx);
      return { status: 200, body: adminResetUsage(ctx, args) };
    case 'admin_activity_log':
      adminGuard(ctx);
      return { status: 200, body: adminActivityLog(n, args) };
    case 'count_feature':
      countFeature(ctx, args.p_feature);
      return { status: 204 };
    case 'count_interest':
      countInterest(ctx, args);
      return { status: 204 };
    case 'interest_counts':
      serviceOnly(ctx, fn);
      return { status: 200, body: interestCounts(n, args) };
    case 'my_account_flags':
      if (ctx.role === 'anon') throw new PgError(401, '42501', 'permission denied for function my_account_flags');
      return { status: 200, body: accountFlagsOf(n, ctx.uid) };
    case 'account_flags_of':
      serviceOnly(ctx, fn);
      return { status: 200, body: accountFlagsOf(n, asUuid(args.p_user)) };
    case 'admin_account_flags':
      adminGuard(ctx);
      return { status: 200, body: adminAccountFlags(n, asUuid(args.p_user)) };
    case 'admin_set_account_flags':
      adminGuard(ctx);
      return { status: 200, body: adminSetAccountFlags(ctx, args) };
    case 'admin_testers':
      adminGuard(ctx);
      return { status: 200, body: adminTesters(n) };
    case 'delete_account_prepare':
      serviceOnly(ctx, fn);
      return { status: 200, body: deleteAccountPrepare(n, args.p_user) };
    default:
      throw new PgError(404, 'PGRST202', `Could not find the function public.${fn} without parameters in the schema cache`);
  }
}

// ---------- PostgREST ----------

function prefer(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(req.headers.prefer ?? '').split(',')) {
    const [k, v] = part.trim().split('=');
    if (k) out[k] = v ?? '';
  }
  return out;
}

function handleRest(req: IncomingMessage, res: ServerResponse, n: Ns, path: string, params: URLSearchParams, rawBody: string) {
  const ctx = contextFor(req, n);
  const method = req.method ?? 'GET';
  n.log.push({ method, path, role: ctx.role, at: Date.now() });
  for (const rule of n.failRules) {
    if (rule.times > 0 && (!rule.method || rule.method === method) && rule.path.test(path)) {
      rule.times--;
      return send(res, rule.status, rule.body);
    }
  }

  if (path.startsWith('rpc/')) {
    const fn = path.slice(4);
    let args: Row = {};
    if (rawBody) args = JSON.parse(rawBody) as Row;
    else for (const [k, v] of params) args[k] = v;
    const out = rpc(ctx, fn, args);
    return out.status === 204 ? send(res, 204) : send(res, out.status, out.body);
  }

  const table = path;
  if (!TABLES[table] || n.missingTables.has(table)) {
    throw new PgError(404, 'PGRST205', `Could not find the table 'public.${table}' in the schema cache`, null, null);
  }
  const def = TABLES[table];
  const pref = prefer(req);
  const select = params.get('select');
  const single = String(req.headers.accept ?? '').includes('vnd.pgrst.object+json');
  const wantRep = pref.return === 'representation';

  const finish = (status: number, rows: Row[], countTotal?: number) => {
    const headers: Record<string, string> = {};
    if (countTotal !== undefined) headers['content-range'] = rows.length ? `0-${rows.length - 1}/${countTotal}` : `*/${countTotal}`;
    const shaped = rows.map((r) => project(r, select));
    if (single) {
      if (shaped.length !== 1) {
        return send(res, 406, { code: 'PGRST116', details: `The result contains ${shaped.length} rows`, hint: null, message: 'JSON object requested, multiple (or no) rows returned' });
      }
      return send(res, status, shaped[0], headers);
    }
    if (method === 'HEAD') {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
      return res.end();
    }
    return send(res, status, shaped, headers);
  };

  if (method === 'GET' || method === 'HEAD') {
    grant(ctx, table, 'select');
    const all = n.rows(table);
    const visible = ctx.role === 'service_role' ? all : all.filter((r) => def.read?.(ctx, r) ?? false);
    let rows = orderRows(filterRows(visible, params), params.get('order'));
    const total = rows.length;
    const offset = Number(params.get('offset') ?? 0);
    let limit = params.has('limit') ? Number(params.get('limit')) : Infinity;
    const range = /^(\d+)-(\d+)$/.exec(String(req.headers.range ?? ''));
    if (range) limit = Math.min(limit, Number(range[2]) - Number(range[1]) + 1);
    rows = rows.slice(offset, offset + limit);
    const counted = /count=exact/.test(String(req.headers.prefer ?? '')) ? total : undefined;
    return finish(range && counted !== undefined && rows.length < total ? 206 : 200, rows, counted);
  }

  if (method === 'POST') {
    const body = rawBody ? (JSON.parse(rawBody) as Row | Row[]) : [];
    const list = Array.isArray(body) ? body : [body];
    const onConflict = params.get('on_conflict')?.split(',');
    const resolution = pref.resolution === 'merge-duplicates' ? 'merge' : pref.resolution === 'ignore-duplicates' ? 'ignore' : undefined;
    const rows = insertRows(ctx, table, list, { onConflict, resolution });
    if (!wantRep) return send(res, 201);
    // What you get back is what you're allowed to read.
    return finish(201, ctx.role === 'service_role' ? rows : rows.filter((r) => def.read?.(ctx, r) ?? false));
  }

  if (method === 'PATCH') {
    const patch = rawBody ? (JSON.parse(rawBody) as Row) : {};
    const rows = updateRows(ctx, table, params, patch);
    if (!wantRep) return send(res, 204);
    return finish(200, rows);
  }

  if (method === 'DELETE') {
    const rows = deleteRows(ctx, table, params);
    if (!wantRep) return send(res, 204);
    return finish(200, rows);
  }
  return send(res, 405, { message: 'Method not allowed' });
}

// ---------- GoTrue ----------

function authError(res: ServerResponse, status: number, errorCode: string, msg: string) {
  return send(res, status, { code: status, error_code: errorCode, msg });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function handleAuth(req: IncomingMessage, res: ServerResponse, n: Ns, path: string, params: URLSearchParams, rawBody: string, baseUrl: string) {
  const method = req.method ?? 'GET';
  n.log.push({ method, path: `auth/${path}`, role: 'anon', at: Date.now() });
  const body = rawBody ? (JSON.parse(rawBody) as Row) : {};
  for (const rule of n.failRules) {
    if (rule.times > 0 && (!rule.method || rule.method === method) && rule.path.test(`auth/${path}`)) {
      rule.times--;
      return send(res, rule.status, rule.body);
    }
  }

  if (path === 'otp' && method === 'POST') {
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return authError(res, 400, 'validation_failed', 'Unable to validate email address: invalid format');
    const prev = n.otps.get(email);
    if (prev && Date.now() - prev.sentAt < n.otpThrottleMs) {
      const wait = Math.ceil((n.otpThrottleMs - (Date.now() - prev.sentAt)) / 1000);
      return authError(res, 429, 'over_email_send_rate_limit', `For security purposes, you can only request this after ${wait} seconds.`);
    }
    if (body.create_user === false && !n.userByEmail(email)) return authError(res, 422, 'otp_disabled', 'Signups not allowed for otp');
    n.ensureUser(email);
    n.otps.set(email, { code: String(randomInt(0, 1_000_000)).padStart(6, '0'), sentAt: Date.now() });
    return send(res, 200, {});
  }

  if (path === 'verify' && method === 'POST') {
    const email = String(body.email ?? '').trim().toLowerCase();
    const token = String(body.token ?? '');
    const otp = n.otps.get(email);
    const u = n.userByEmail(email);
    if (!otp || !u || otp.code !== token || Date.now() - otp.sentAt > 3_600_000) {
      return authError(res, 403, 'otp_expired', 'Token has expired or is invalid');
    }
    n.otps.delete(email);
    u.email_confirmed_at ??= nowIso();
    return send(res, 200, issueSession(n, u, baseUrl));
  }

  if (path === 'user' && method === 'GET') {
    const token = bearer(req);
    const s = token ? sessionsByAccess.get(token) : undefined;
    if (!s || s.ns !== n.name) return authError(res, 403, 'bad_jwt', 'invalid JWT: unable to parse or verify signature, token is malformed');
    if (s.exp * 1000 < Date.now()) return authError(res, 403, 'bad_jwt', 'invalid JWT: token has invalid claims: token is expired');
    const u = n.users.get(s.uid);
    if (!u) return authError(res, 403, 'user_not_found', 'User from sub claim in JWT does not exist');
    return send(res, 200, userJson(u));
  }

  if (path === 'token' && method === 'POST' && params.get('grant_type') === 'refresh_token') {
    const s = sessionsByRefresh.get(String(body.refresh_token ?? ''));
    if (!s || s.ns !== n.name) return authError(res, 400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
    // A refresh token is used up once used, but like GoTrue's reuse interval (10 s by
    // default) it still works for a few seconds after: a page reloaded while its refresh was
    // in flight never stored the new token and tries the old one again. (Tests that fix the
    // browser clock in the future make every token look expired, so they refresh on each
    // page load.) The old access token, a JWT, stays valid until it expires, as with GoTrue
    // and PostgREST: requests already sent with it still work.
    if (s.usedAt !== undefined && Date.now() - s.usedAt > REFRESH_REUSE_MS) {
      return authError(res, 400, 'refresh_token_already_used', 'Invalid Refresh Token: Already Used');
    }
    s.usedAt ??= Date.now();
    const u = n.users.get(s.uid);
    if (!u) return authError(res, 400, 'user_not_found', 'User not found');
    return send(res, 200, issueSession(n, u, baseUrl));
  }

  if (path === 'logout' && method === 'POST') {
    const token = bearer(req);
    const s = token ? sessionsByAccess.get(token) : undefined;
    if (s) {
      for (const [k, v] of sessionsByAccess) if (v.uid === s.uid) sessionsByAccess.delete(k);
      for (const [k, v] of sessionsByRefresh) if (v.uid === s.uid) sessionsByRefresh.delete(k);
    }
    return send(res, 204);
  }

  if (path === 'authorize' && method === 'GET') {
    // Google sign-in isn't faked end to end: show a page that says where the app sent us.
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><title>Fake OAuth</title><h1>Fake ${params.get('provider')} sign-in</h1><p id="redirect">${params.get('redirect_to') ?? ''}</p>`);
  }

  if (path === 'admin/users' && method === 'GET') {
    if (String(req.headers.apikey ?? '') !== SECRET_KEY) return authError(res, 401, 'no_authorization', 'This endpoint requires a valid service role key');
    const page = Number(params.get('page') ?? 1);
    const per = Number(params.get('per_page') ?? 50);
    const all = [...n.users.values()];
    return send(res, 200, { users: all.slice((page - 1) * per, page * per).map(userJson), aud: 'authenticated' });
  }

  const one = /^admin\/users\/([^/]+)$/.exec(path);
  if (one && (method === 'GET' || method === 'DELETE')) {
    if (String(req.headers.apikey ?? '') !== SECRET_KEY) return authError(res, 401, 'no_authorization', 'This endpoint requires a valid service role key');
    const u = n.users.get(decodeURIComponent(one[1]));
    if (!u) return authError(res, 404, 'user_not_found', 'User not found');
    if (method === 'GET') return send(res, 200, userJson(u));
    // Deleting the sign-in: its sessions end, and rows keyed to the account go with it
    // (on delete cascade in the migrations).
    n.users.delete(u.id);
    for (const [k, v] of sessionsByAccess) if (v.uid === u.id) sessionsByAccess.delete(k);
    for (const [k, v] of sessionsByRefresh) if (v.uid === u.id) sessionsByRefresh.delete(k);
    for (const t of ['user_plans', 'usage_daily', 'plan_grants', 'billing_customers', 'referral_codes', 'referral_rewards', 'feature_use', 'account_flags']) {
      n.tables.set(t, n.rows(t).filter((r) => r.user_id !== u.id));
    }
    return send(res, 200, {});
  }

  if (path === 'settings') return send(res, 200, { external: { email: true, google: true }, disable_signup: false });
  return authError(res, 404, 'not_found', `No route for ${method} /auth/v1/${path}`);
}

// ---------- Entry point ----------

/** Which namespace a request belongs to: /ns/<name>/… (server functions) or the x-e2e-ns header (the browser). */
export function splitNs(req: IncomingMessage, pathname: string): { nsName: string; rest: string } {
  const m = /^\/ns\/([^/]+)(\/.*)$/.exec(pathname);
  if (m) return { nsName: decodeURIComponent(m[1]), rest: m[2] };
  const h = req.headers['x-e2e-ns'];
  return { nsName: typeof h === 'string' && h ? h : 'default', rest: pathname };
}

/**
 * Gates line up two requests for race tests: a request matching `hold` waits until one
 * matching `until` arrives (or `timeoutMs`), and that one is then answered `thenDelayMs` later.
 */
export interface Gate {
  hold: RegExp;
  until: RegExp;
  thenDelayMs: number;
  timeoutMs: number;
  release?: () => void;
  released: boolean;
}

async function passGates(n: Ns, path: string) {
  for (const g of n.gates) {
    if (!g.released && g.until.test(path)) {
      g.released = true;
      g.release?.();
      await new Promise((r) => setTimeout(r, g.thenDelayMs));
    }
  }
  for (const g of n.gates) {
    if (!g.released && g.hold.test(path)) {
      await new Promise<void>((r) => {
        const timer = setTimeout(r, g.timeoutMs);
        g.release = () => {
          clearTimeout(timer);
          r();
        };
      });
    }
  }
}

export async function handleSupabase(req: IncomingMessage, res: ServerResponse, baseUrl: string): Promise<void> {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return void res.end();
  }
  const url = new URL(req.url ?? '/', baseUrl);
  const { nsName, rest } = splitNs(req, url.pathname);
  const n = ns(nsName);
  const rawBody = req.method === 'GET' || req.method === 'HEAD' ? '' : await readBody(req);
  if (rest.startsWith('/rest/v1/')) await passGates(n, rest.slice('/rest/v1/'.length));
  try {
    if (rest.startsWith('/rest/v1/')) return void handleRest(req, res, n, rest.slice('/rest/v1/'.length), url.searchParams, rawBody);
    if (rest.startsWith('/auth/v1/')) return void handleAuth(req, res, n, rest.slice('/auth/v1/'.length), url.searchParams, rawBody, baseUrl);
    return void send(res, 404, { message: `fake supabase: no route ${req.method} ${rest}` });
  } catch (e) {
    if (e instanceof PgError) return send(res, e.status, e.body());
    if (e instanceof SyntaxError) return send(res, 400, { code: 'PGRST102', message: 'Empty or invalid json', details: null, hint: null });
    console.error('[fake supabase] error', e);
    return send(res, 500, { code: 'XX000', message: String(e), details: null, hint: null });
  }
}

// ---------- For the control API ----------

export const serviceCtx = svc;
export { useQuota, planStatus, myPlan };
