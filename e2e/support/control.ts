// Client for the harness control API (e2e/server/main.ts, http://localhost:8101/__e2e).
// Each test has its own namespace; everything here acts on that namespace only.

export const WEB = 'http://localhost:8100';
export const SUPABASE = 'http://localhost:8101';

export type AiRoute = 'recipes' | 'idea' | 'high-protein' | 'receipt' | 'order' | 'food-photo' | 'parse-items' | 'read-recipe-text' | 'find-recipes';
export type AiReply =
  | { json: unknown; delayMs?: number }
  | { text: string; delayMs?: number }
  | { refusal: true }
  | { status: number; type?: string; message?: string }
  | { timeout: true }
  | { networkError: true };

/**
 * A tag for recipes in a scripted AI answer: the fake Claude API (e2e/server/anthropic.ts)
 * puts the meal the app asked for in its place ("Meal: lunch." in the prompt; dinner when
 * the prompt names none), as its own answers do. Tonight's Meal chip follows the clock
 * (breakfast before 11 am, lunch until 3 pm, then dinner) and hides ideas that don't suit
 * it, so a fixed meal tag would make a test pass or fail by the time of day. No single tag
 * set suits every meal: a breakfast tag rules out dinner, and a dessert tag rules out lunch
 * and dinner.
 */
export const MEAL_ASKED = '<the meal asked for>';

export interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  expires_in: number;
  token_type: string;
  user: { id: string; email: string };
}

export type Row = Record<string, unknown>;

export class Control {
  constructor(readonly ns: string) {}

  private async call<T>(path: string, body?: object): Promise<T> {
    const url = `${SUPABASE}/__e2e/${path}${body ? '' : `${path.includes('?') ? '&' : '?'}ns=${encodeURIComponent(this.ns)}`}`;
    const res = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ns: this.ns, ...body }) } : undefined);
    if (!res.ok) throw new Error(`control ${path}: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  reset = () => this.call('reset', {});
  /** The 6-digit code the fake emailed to this address (null if none). */
  otp = async (email: string) => (await this.call<{ code: string | null }>(`otp?email=${encodeURIComponent(email)}`)).code;
  user = (email: string, opts: { createdAt?: string; confirmed?: boolean } = {}) => this.call<{ id: string; email: string }>('users', { email, ...opts });
  users = () => this.call<{ id: string; email: string; created_at: string }[]>('users');
  session = (email: string, opts: { expiresIn?: number; createdAt?: string } = {}) => this.call<Session>('session', { email, ...opts });
  makeAdmin = (email: string) => this.call('admin', { email });
  setPlan = (email: string, plan: 'free' | 'paid' | 'family', paidUntil: string | null = null) => this.call('plan', { email, plan, paidUntil });
  inviteReward = (email: string, bonusUntil: string) => this.call('reward', { email, bonusUntil });
  /** Paid time the admin gave (plan_grants, migration 0016). */
  gift = (email: string, paidUntil: string, note = '') => this.call('gift', { email, paidUntil, note });
  /** Save an admin setting (app_settings) the way Admin does, and make the server re-read it now. */
  setting = (key: string, value: unknown) => this.insert('app_settings', [{ key, value }], true);
  /** Stripe charges Admin → user → Payments shows, per customer id. */
  charges = (charges: { customer: string; amount: number; status: string; failure?: string }[]) => this.call('charges', { charges });
  stripeState = () => this.call<{ subscriptions: Row[]; adminCalls: string[] }>('stripe');
  /** Someone who already pays: a running subscription and their billing row. */
  subscription = (email: string, status = 'active') => this.call<{ id: string; customer: string }>('subscription', { email, status });
  missing = (what: { tables?: string[]; functions?: string[]; columns?: Record<string, string[]> }) => this.call('missing', what);
  /** Make the next `times` matching Supabase requests fail with this answer. Path is a regex over "rest/v1/..." paths without the prefix, or "auth/<path>". */
  fail = (rule: { path: string; status: number; body?: unknown; method?: string; times?: number }) => this.call('fail', rule);
  otpThrottle = (ms: number) => this.call('otp-throttle', { ms });
  /** Hold Supabase requests matching `hold` until one matching `until` arrives; answer that one `thenDelayMs` later. Regexes over "rest/v1/…" paths without the prefix. */
  gate = (hold: string, until: string, thenDelayMs = 300, timeoutMs = 15_000) => this.call('gate', { hold, until, thenDelayMs, timeoutMs });
  env = (vars: Record<string, string | null>) => this.call('env', { vars });
  ai = (route: AiRoute, replies: AiReply[]) => this.call('ai', { route, replies });
  aiCalls = () => this.call<{ route: AiRoute; system: string; prompt: string; images: number }[]>('ai-calls');
  site = (url: string, page: { status?: number; headers?: Record<string, string>; body: string; location?: string }) => this.call('site', { url, page });
  social = (script: { youtubeError?: { status: number; reason: string }; instagram?: { status?: number; body: string }; instacart?: { status: number; body: unknown } }) =>
    this.call('social', { script });
  blocked = () => this.call<string[]>('blocked');
  log = () => this.call<{ method: string; path: string; role: string }[]>('log');
  stripeDown = (down: boolean) => this.call('stripe-down', { down });
  rows = (table: string) => this.call<Row[]>(`table/${table}`);
  insert = (table: string, rows: Row[], upsert = false) => this.call<Row[]>(`table/${table}/insert`, { rows, upsert });
  patch = (table: string, match: Row, set: Row) => this.call<Row[]>(`table/${table}/patch`, { match, set });
  remove = (table: string, match: Row) => this.call(`table/${table}/delete`, { match });
}
