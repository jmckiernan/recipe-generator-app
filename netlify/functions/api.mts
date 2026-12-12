// The hosted web app's AI routes: POST /api/recipes, /api/receipt,
// /api/find-recipes, /api/fetch-recipe. Same logic as the local server (server/core.ts).
//
// Only signed-in FridgeChef users can call these, so a stranger who finds the
// site can't spend your Claude credit. The caller sends their Supabase login
// token; we ask Supabase who it belongs to.
//
// Environment variables (Netlify → Project configuration → Environment variables,
// scope must include Functions):
//   ANTHROPIC_API_KEY  your Claude API key (mark it secret)
//   SUPABASE_URL       https://<project>.supabase.co
//   SUPABASE_ANON_KEY  the project's publishable / anon key
//   ALLOWED_EMAILS     optional: comma-separated emails allowed to use AI
//   SUPABASE_SERVICE_ROLE_KEY  optional (mark it secret): saves AI recipes to the
//                      recipe bank as drafts for review (server/bank.ts). Never put it in the app.

import type { Config, Context } from '@netlify/functions';
import { BODY_LIMIT, handleApi, ROUTES, type Route } from '../../server/core.js';

const json = (status: number, body: unknown) => Response.json(body, { status });

async function signedInEmail(req: Request): Promise<string | null> {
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
  return user.id ? (user.email ?? '').toLowerCase() : null;
}

export default async (req: Request, context: Context) => {
  const route = context.params.route as Route;
  if (!ROUTES.includes(route)) return json(404, { error: 'Not found' });

  const email = await signedInEmail(req);
  if (email === null) return json(401, { error: 'Sign in (Taste → Household) to use AI features.' });
  const allowed = (Netlify.env.get('ALLOWED_EMAILS') ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length && !allowed.includes(email)) return json(403, { error: 'AI features are not enabled for this account.' });

  const text = await req.text();
  if (text.length > BODY_LIMIT[route]) return json(413, { error: 'Request too large' });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'Invalid JSON' });
  }
  // Stream the answer: a space every few seconds while the AI works keeps the
  // connection alive (an idle one gets cut and the app sees an HTML error page),
  // then the JSON. Leading spaces are still valid JSON. Errors go in the body,
  // since the status line is sent before the answer is ready.
  const enc = new TextEncoder();
  const work = handleApi(route, body);
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(enc.encode(' '));
      const beat = setInterval(() => controller.enqueue(enc.encode(' ')), 4_000);
      try {
        const out = await work;
        const payload = out.status >= 400 ? { ...(out.body as object), status: out.status } : out.body;
        controller.enqueue(enc.encode(JSON.stringify(payload)));
      } catch {
        controller.enqueue(enc.encode(JSON.stringify({ error: 'Internal error', status: 500 })));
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
