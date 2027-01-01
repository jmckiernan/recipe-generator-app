// The hosted web app's AI routes: POST /api/recipes, /api/high-protein, /api/receipt,
// /api/find-recipes, /api/fetch-recipe, /api/youtube-*, /api/instagram-post,
// /api/read-recipe-text. Same logic as the local server (server/core.ts).
// Features the admin made paid (server/features.ts) answer 402 to the free plan.
//
// Only signed-in Already Dinner users can call these, so a stranger who finds the
// site can't spend your Claude credit. The caller sends their Supabase login
// token; we ask Supabase who it belongs to.
//
// Environment variables (Netlify → Project configuration → Environment variables,
// scope must include Functions):
//   ANTHROPIC_API_KEY  your Claude API key (mark it secret)
//   SUPABASE_URL       https://<project>.supabase.co
//   SUPABASE_ANON_KEY  the project's publishable / anon key
//   ALLOWED_EMAILS     optional: comma-separated emails allowed to use AI
//   YOUTUBE_API_KEY    optional: YouTube Data API v3 key, for recipe-video search (mark it secret)
//   BRAVE_SEARCH_API_KEY  optional, paid: a Brave Search API key (api-dashboard.search.brave.com).
//                      "Find on your sites" uses it only once Admin → Features → Recipe site
//                      search is set to Brave Search; until then it uses Claude's web search,
//                      which many big recipe sites block (server/siteSearch.ts). Mark it secret.
//   SUPABASE_SECRET_KEY  optional: the project's secret key (sb_secret_…, or the legacy
//                      service_role key). Turns on per-user daily limits, paid-only
//                      features, and the shared YouTube cache (run
//                      supabase/migrations/0004_usage_limits.sql first),
//                      and saves AI recipes to the recipe bank as drafts for review
//                      (server/bank.ts, needs 0007_recipe_bank.sql). It also reads the
//                      admin's settings: pausing AI and the daily AI spending cap
//                      (Admin → AI & costs; the cap needs 0016_admin_controls.sql).
//                      Server only: mark it secret, never put it in an EXPO_PUBLIC_ variable.
//                      SUPABASE_SERVICE_ROLE_KEY is read too, as an older name for it.
//                      Also records what each AI request cost in public.ai_calls
//                      (needs 0013_ai_calls.sql; Admin → Stats shows the totals).
//                      With 0019_admin_accounts.sql it also reads the switches the admin
//                      sets on one account (tester, blocked from AI) and on each feature
//                      (on, testers only, off).
//   AI_MODEL_RECIPES, AI_MODEL_READING, AI_MODEL  optional: which Claude model the AI
//                      features use (default claude-haiku-5-5; see server/aiModels.ts).
//                      A model picked for a feature under Admin → AI wins over these.

import type { Config, Context } from '@netlify/functions';
import { BODY_LIMIT, handleApi, ROUTES, type Route } from '../../server/core.js';
import { supabaseAiLedger } from '../../server/aiCost.js';
import { type ApiContext, supabaseServer } from '../../server/limits.js';
import { localizeMessage, type Lang } from '../../server/language.js';

const json = (status: number, body: unknown) => Response.json(body, { status });
/** The app sends its language in a header too, for errors before the body is read. */
const langOf = (req: Request): Lang => (req.headers.get('x-app-language') === 'es' ? 'es' : 'en');
const fail = (req: Request, status: number, error: string) => json(status, { error: localizeMessage(error, langOf(req)) });

async function signedInUser(req: Request): Promise<{ id: string; email: string } | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const url = Netlify.env.get('SUPABASE_URL');
  const key = Netlify.env.get('SUPABASE_ANON_KEY');
  if (!token || !url || !key) return null;
  const res = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, {
    headers: { apikey: key, authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { email?: string; id?: string };
  return user.id ? { id: user.id, email: (user.email ?? '').toLowerCase() } : null;
}

/** Daily limits, the shared cache and the AI cost record, when the secret key is set. */
function apiContext(userId: string): ApiContext {
  const url = Netlify.env.get('SUPABASE_URL');
  const key = Netlify.env.get('SUPABASE_SECRET_KEY') ?? Netlify.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return {};
  const sb = supabaseServer(url, key);
  return {
    cache: sb.cache,
    meter: sb.meterFor(userId),
    featureAccess: sb.featureAccess,
    settings: sb.settings,
    aiUsedToday: sb.aiUsedToday,
    aiSpentToday: sb.aiSpentToday,
    accountFlags: () => sb.accountFlags(userId),
    ledger: supabaseAiLedger(url, key, userId),
  };
}

export default async (req: Request, context: Context) => {
  const route = context.params.route as Route;
  if (!ROUTES.includes(route)) return fail(req, 404, 'Not found');

  const user = await signedInUser(req);
  if (user === null) return fail(req, 401, 'Sign in (Taste → Household) to use AI features.');
  const allowed = (Netlify.env.get('ALLOWED_EMAILS') ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length && !allowed.includes(user.email)) return fail(req, 403, 'AI features are not enabled for this account.');

  const text = await req.text();
  if (text.length > BODY_LIMIT[route]) return fail(req, 413, 'Request too large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(req, 400, 'Invalid JSON');
  }
  // Stream the answer: a space every few seconds while the AI works keeps the
  // connection alive (an idle one gets cut and the app sees an HTML error page),
  // then the JSON. Leading spaces are still valid JSON. Errors go in the body,
  // since the status line is sent before the answer is ready.
  const enc = new TextEncoder();
  const work = handleApi(route, body, apiContext(user.id));
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(enc.encode(' '));
      const beat = setInterval(() => controller.enqueue(enc.encode(' ')), 4_000);
      try {
        const out = await work;
        const payload = out.status >= 400 ? { ...(out.body as object), status: out.status } : out.body;
        controller.enqueue(enc.encode(JSON.stringify(payload)));
      } catch {
        controller.enqueue(enc.encode(JSON.stringify({ error: localizeMessage('Internal error', langOf(req)), status: 500 })));
      } finally {
        clearInterval(beat);
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
};

export const config: Config = {
  path: '/api/:route',
  method: 'POST',
};
