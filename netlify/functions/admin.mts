// The owner dashboard (logic in server/adminStats.ts):
//   GET /api/admin/stats  signed in AND listed in public.app_admins: sign-ups, daily
//                         active people, AI requests and estimated cost, plans,
//                         households and recipe bank size. Everyone else: 401 / 403.
//
// Read only. Uses the env vars /api already has (Netlify → Project configuration →
// Environment variables, scope must include Functions):
//   SUPABASE_URL, SUPABASE_ANON_KEY  to check the caller's login token
//   SUPABASE_SECRET_KEY              to read app_admins and the counts (server only, secret;
//                                    SUPABASE_SERVICE_ROLE_KEY is read too, as an older name)
// Admins are the accounts in app_admins (migration 0005_app_settings.sql); no new env var.

import type { Config, Context } from '@netlify/functions';
import { handleAdminStats } from '../../server/adminStats.js';

const env = (name: string) => Netlify.env.get(name) || undefined;
const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export default async (req: Request, context: Context) => {
  if (context.params.action !== 'stats') return json(404, { error: 'Not found' });
  try {
    const { status, body } = await handleAdminStats(req, {
      supabaseUrl: env('SUPABASE_URL'),
      anonKey: env('SUPABASE_ANON_KEY'),
      secretKey: env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY'),
    });
    return json(status, body);
  } catch (e) {
    console.error('admin stats failed', e);
    return json(500, { error: 'Couldn’t load the stats. Try again in a minute.' });
  }
};

export const config: Config = {
  path: '/api/admin/:action',
  method: 'GET',
};
