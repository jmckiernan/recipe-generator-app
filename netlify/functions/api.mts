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
  const out = await handleApi(route, body);
  return json(out.status, out.body);
};

export const config: Config = {
  path: '/api/:route',
  method: 'POST',
};
