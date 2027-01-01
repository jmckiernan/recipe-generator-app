// Send the shopping list to Instacart (logic in server/delivery.ts):
//   GET  /api/delivery/status     → { instacart: true|false }  (is the key set?)
//   POST /api/delivery/instacart  signed in, { items: [...] } → { url } of a shoppable
//                                 Instacart list page, or 503 "not set up yet"
//
// Environment variables (Netlify → Project configuration → Environment variables,
// scope must include Functions):
//   INSTACART_API_KEY   from the Instacart Developer Dashboard (mark it secret).
//                       Unset → 503 and the app falls back to copy/search links.
//   INSTACART_API_URL   optional. https://connect.dev.instacart.tools for a Development
//                       key; leave unset for production (https://connect.instacart.com).
//   SUPABASE_URL, SUPABASE_ANON_KEY  (already set for /api), to check who's signed in.

import type { Config, Context } from '@netlify/functions';
import { signedInUser } from '../../server/auth.js';
import { createInstacartList, deliveryStatus, NOT_SET_UP, type Reply } from '../../server/delivery.js';

const json = ({ status, body }: Reply) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const env = (name: string) => Netlify.env.get(name) || undefined;

export default async (req: Request, context: Context) => {
  const action = context.params.action;
  const cfg = { apiKey: env('INSTACART_API_KEY'), baseUrl: env('INSTACART_API_URL'), siteUrl: env('URL') };

  if (action === 'status' && req.method === 'GET') return json(deliveryStatus(cfg));
  if (action !== 'instacart' || req.method !== 'POST') return json({ status: 404, body: { error: 'Not found' } });
  if (!cfg.apiKey) return json({ status: 503, body: { error: NOT_SET_UP } });

  // Only Already Dinner users can make list pages with the key.
  const user = await signedInUser(req, env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'));
  if (!user) return json({ status: 401, body: { error: 'Sign in (Taste → Household) to send your list to Instacart.' } });

  const text = await req.text();
  if (text.length > 50_000) return json({ status: 413, body: { error: 'Request too large' } });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ status: 400, body: { error: 'Invalid JSON' } });
  }
  return json(await createInstacartList(cfg, body));
};

export const config: Config = {
  path: '/api/delivery/:action',
  method: ['GET', 'POST'],
};
