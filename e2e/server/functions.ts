// Runs the real Netlify functions (netlify/functions/*.mts) in this process, the way
// Netlify would: a Web Request in, a Web Response out, `Netlify.env.get` for
// settings and `context.params` for the path. Each request runs in its test's
// namespace, and the functions see that namespace's Supabase URL and settings.
//
// billing.mts and admin.mts build a real Stripe client, which would call Stripe;
// they're mirrored here line for line with the fake Stripe in its place.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { als, currentNs, envOverrides } from './context';
import { ANON_KEY, SECRET_KEY } from './supabase';
import { fakeAdminStripe, fakeDeleteStripe, fakeStripe } from './stripe';
import { settingsReader } from '../../server/settings';
import { memoryCache } from '../../server/limits';
import { ANTHROPIC_HOST } from './outside';

export const WEB_PORT = 8100;
export const SUPABASE_PORT = 8101;
export const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
const SUPABASE_ORIGIN = `http://localhost:${SUPABASE_PORT}`;

/** What every test starts with: everything configured, like the live site. */
const BASE_ENV: Record<string, string> = {
  SUPABASE_ANON_KEY: ANON_KEY,
  SUPABASE_SECRET_KEY: SECRET_KEY,
  ANTHROPIC_API_KEY: 'sk-ant-e2e-fake-key',
  ANTHROPIC_BASE_URL: `http://${ANTHROPIC_HOST}`,
  YOUTUBE_API_KEY: 'e2e-youtube-key',
  STRIPE_SECRET_KEY: 'sk_test_e2e',
  STRIPE_PRICE_ID: 'price_e2e_monthly',
  STRIPE_PRICE_ID_YEARLY: 'price_e2e_yearly',
  STRIPE_PRICE_ID_FAMILY: 'price_e2e_family',
  STRIPE_PRICE_ID_FAMILY_YEARLY: 'price_e2e_family_yearly',
  STRIPE_TRIAL_DAYS: '7',
  STRIPE_WEBHOOK_SECRET: 'whsec_e2e',
  INSTACART_API_KEY: 'e2e-instacart-key',
  INSTACART_API_URL: 'https://connect.dev.instacart.tools',
  URL: WEB_ORIGIN,
};

/** A setting as this test's functions see it. */
export function envFor(ns: string, name: string): string | undefined {
  const o = envOverrides.get(ns);
  if (o && name in o) return o[name] ?? undefined;
  if (name === 'SUPABASE_URL' || name === 'EXPO_PUBLIC_SUPABASE_URL') return `${SUPABASE_ORIGIN}/ns/${encodeURIComponent(ns)}`;
  if (name === 'EXPO_PUBLIC_SUPABASE_ANON_KEY') return ANON_KEY;
  return BASE_ENV[name];
}

const SCOPED = new Set([...Object.keys(BASE_ENV), 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ALLOWED_EMAILS', 'AI_MODEL', 'AI_MODEL_RECIPES', 'AI_MODEL_READING']);

/** Netlify's global, and process.env for server code that reads it directly. */
export function installNetlifyEnv() {
  (globalThis as unknown as { Netlify: unknown }).Netlify = { env: { get: (name: string) => envFor(currentNs(), name) } };
  const real = process.env;
  process.env = new Proxy(real, {
    get(target, key) {
      if (typeof key === 'string' && SCOPED.has(key)) return envFor(currentNs(), key);
      return Reflect.get(target, key);
    },
  });
}

type Handler = (req: Request, context: { params: Record<string, string> }) => Promise<Response> | Response;
interface Fn {
  pattern: RegExp;
  methods: string[];
  param: string;
  load: () => Promise<Handler>;
}

// Netlify's Context has more than params; the functions here only read params.
const mod = (p: Promise<{ default: unknown }>) => p.then((m) => m.default as Handler);

const FUNCTIONS: Fn[] = [
  { pattern: /^\/api\/billing\/([^/]+)$/, methods: ['POST'], param: 'action', load: async () => billingHandler },
  { pattern: /^\/api\/referral\/([^/]+)$/, methods: ['POST'], param: 'action', load: () => mod(import('../../netlify/functions/referral.mts')) },
  { pattern: /^\/api\/delivery\/([^/]+)$/, methods: ['GET', 'POST'], param: 'action', load: () => mod(import('../../netlify/functions/delivery.mts')) },
  { pattern: /^\/api\/admin\/([^/]+)$/, methods: ['GET', 'POST'], param: 'action', load: async () => adminHandler },
  { pattern: /^\/api\/([^/]+)$/, methods: ['POST'], param: 'route', load: () => mod(import('../../netlify/functions/api.mts')) },
  { pattern: /^\/r\/([^/]+)$/, methods: ['GET'], param: 'id', load: () => mod(import('../../netlify/functions/share.mts')) },
  { pattern: /^\/(sitemap\.xml|robots\.txt)$/, methods: ['GET'], param: 'file', load: () => mod(import('../../netlify/functions/share.mts')) },
];

const loaded = new Map<Fn, Handler>();

export function matchFunction(method: string, pathname: string): { fn: Fn; params: Record<string, string> } | undefined {
  for (const fn of FUNCTIONS) {
    const m = fn.pattern.exec(pathname);
    // Netlify only sends a function the methods in its config; anything else falls through.
    if (m && fn.methods.includes(method === 'HEAD' ? 'GET' : method)) return { fn, params: { [fn.param]: decodeURIComponent(m[1]) } };
  }
  return undefined;
}

async function readAll(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** Calls a Netlify function with a Node request, inside the request's namespace. */
export async function runFunction(req: IncomingMessage, res: ServerResponse, ns: string, fn: Fn, params: Record<string, string>) {
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readAll(req);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  const request = new Request(`${WEB_ORIGIN}${req.url}`, { method: req.method, headers, body: body ? new Uint8Array(body) : undefined });
  let handler = loaded.get(fn);
  if (!handler) {
    handler = await fn.load();
    loaded.set(fn, handler);
  }
  const h = handler;
  const response = await als.run({ ns }, async () => {
    try {
      return await h(request, { params });
    } catch (e) {
      // Netlify answers an uncaught error with a 500 page.
      console.error('[e2e] function threw', e);
      return new Response('Internal Server Error (function threw)', { status: 500 });
    }
  });
  const out: Record<string, string> = {};
  response.headers.forEach((v, k) => (out[k] = v));
  res.writeHead(response.status, out);
  if (!response.body || req.method === 'HEAD') return void res.end();
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(Buffer.from(value));
  }
  res.end();
}

// ---------- billing.mts, with the fake Stripe ----------

const billingHandler: Handler = async (req, context) => {
  const billing = await import('../../server/billing');
  const { signedInUser } = await import('../../server/auth');
  const json = ({ status, body }: { status: number; body: unknown }) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
  const env = (name: string) => envFor(currentNs(), name) || undefined;

  const deps = (): import('../../server/billing').BillingDeps | null => {
    const stripeKey = env('STRIPE_SECRET_KEY');
    const priceId = env('STRIPE_PRICE_ID');
    const url = env('SUPABASE_URL');
    const serverKey = env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY');
    if (!stripeKey || !priceId || !url || !serverKey) return null;
    return {
      stripe: fakeStripe(currentNs(), WEB_ORIGIN),
      store: billing.supabaseBillingStore(url, serverKey),
      priceId,
      yearlyPriceId: env('STRIPE_PRICE_ID_YEARLY'),
      familyPriceId: env('STRIPE_PRICE_ID_FAMILY'),
      familyYearlyPriceId: env('STRIPE_PRICE_ID_FAMILY_YEARLY'),
      trialDays: billing.parseTrialDays(env('STRIPE_TRIAL_DAYS')),
      siteUrl: env('URL') ?? new URL(req.url).origin,
    };
  };

  const action = context.params.action;
  if (!['checkout', 'portal', 'options', 'webhook'].includes(action)) return json({ status: 404, body: { error: 'Not found' } });
  const d = deps();
  if (!d) return json(billing.refusal(503, 'not_set_up'));
  try {
    const saved = await settingsReader(env('SUPABASE_URL')!, (env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY'))!)();
    d.settings = saved.billing;
    if (action === 'webhook') {
      const secret = env('STRIPE_WEBHOOK_SECRET');
      if (!secret) return json(billing.refusal(503, 'not_set_up'));
      return json(await billing.handleWebhook(d, await req.text(), req.headers.get('stripe-signature'), secret));
    }
    const user = await signedInUser(req, env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'));
    if (!user) return json(billing.refusal(401, 'sign_in'));
    d.trialDays = billing.chooseTrialDays(saved.trialDays, env('STRIPE_TRIAL_DAYS'));
    if (action === 'options') return json(await billing.billingOptions(d, user));
    if (action === 'portal') return json(await billing.createPortal(d, user));
    const body: unknown = await req.json().catch(() => ({}));
    return json(await billing.createCheckout(d, user, billing.parsePeriod(body), billing.parseTier(body)));
  } catch (e) {
    console.error(`billing ${action} failed`, e);
    return json(billing.refusal(500, 'failed'));
  }
};

// ---------- admin.mts, with the fake Stripe ----------

/** admin.mts keeps Revenue for 2 minutes per function instance; here, per test. */
const revenueCaches = new Map<string, ReturnType<typeof memoryCache>>();
const statsCaches = new Map<string, ReturnType<typeof memoryCache>>();

const adminHandler: Handler = async (req, context) => {
  const { handleAdminBilling } = await import('../../server/adminBilling');
  const { handleAdminStats } = await import('../../server/adminStats');
  const { handleDeleteAccount } = await import('../../server/adminAccounts');
  const { parseTrialDays } = await import('../../server/billing');
  const env = (name: string) => envFor(currentNs(), name) || undefined;
  const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
  const GET_ACTIONS = new Set(['stats', 'revenue', 'billing', 'payments']);
  const POST_ACTIONS = new Set(['promo', 'delete-account']);
  const action = context.params.action;
  const allowed = req.method === 'POST' ? POST_ACTIONS : GET_ACTIONS;
  if (!GET_ACTIONS.has(action) && !POST_ACTIONS.has(action)) return json(404, { error: 'Not found' });
  if (!allowed.has(action)) return json(405, { error: 'Method not allowed' });
  const supabase = {
    supabaseUrl: env('SUPABASE_URL'),
    anonKey: env('SUPABASE_ANON_KEY'),
    secretKey: env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY'),
  };
  const trialEnvDays = parseTrialDays(env('STRIPE_TRIAL_DAYS'));
  const ns = currentNs();
  let cache = revenueCaches.get(ns);
  if (!cache) revenueCaches.set(ns, (cache = memoryCache(4)));
  try {
    if (action === 'stats') {
      // Each test's own stats cache, so one test's numbers never show in another's.
      let stats = statsCaches.get(ns);
      if (!stats) statsCaches.set(ns, (stats = memoryCache(4)));
      const { status, body } = await handleAdminStats(req, { ...supabase, stripeTrialDays: trialEnvDays, cache: stats });
      return json(status, body);
    }
    const stripeKey = env('STRIPE_SECRET_KEY');
    if (action === 'delete-account') {
      const { status, body } = await handleDeleteAccount(req, { ...supabase, stripe: stripeKey ? fakeDeleteStripe(ns) : null });
      return json(status, body);
    }
    const { status, body } = await handleAdminBilling(req, action as 'revenue' | 'billing' | 'payments' | 'promo', {
      ...supabase,
      stripe: stripeKey ? fakeAdminStripe(ns) : null,
      stripeKey,
      webhookSecretSet: Boolean(env('STRIPE_WEBHOOK_SECRET')),
      priceId: env('STRIPE_PRICE_ID'),
      yearlyPriceId: env('STRIPE_PRICE_ID_YEARLY'),
      familyPriceId: env('STRIPE_PRICE_ID_FAMILY'),
      familyYearlyPriceId: env('STRIPE_PRICE_ID_FAMILY_YEARLY'),
      trialEnvDays,
      siteUrl: env('URL'),
      cache,
    });
    return json(status, body);
  } catch (e) {
    console.error(`admin ${action} failed`, e);
    return json(500, { error: 'Something went wrong on the server. Try again in a minute.' });
  }
};

/** Sends a Stripe event to the billing webhook, as Stripe would after checkout. */
export async function deliverStripeEvent(ns: string, event: unknown): Promise<Response> {
  const req = new Request(`${WEB_ORIGIN}/api/billing/webhook`, {
    method: 'POST',
    headers: { 'stripe-signature': 'e2e-signature', 'content-type': 'application/json' },
    body: JSON.stringify(event),
  });
  return als.run({ ns }, () => billingHandler(req, { params: { action: 'webhook' } }));
}
