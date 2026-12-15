// Invite a friend (logic in server/referral.ts):
//   POST /api/referral/me      signed in: your invite code (made the first time) and counts
//   POST /api/referral/redeem  signed in, { code }: redeem a friend's invite for a free week each
//
// Who is asking comes from their Supabase login token, never the request body.
// Needs SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SECRET_KEY (already set for /api)
// and supabase/migrations/0012_referrals.sql. Until 0012 is run, redeem answers 503
// and /me answers 200 { available: false } (the app hides the Invite card).
// The rules (free days, account age, yearly cap) and the on/off switch come from
// Admin → Invites (app_settings 'referral_rules', server/settings.ts).

import type { Config, Context } from '@netlify/functions';
import { signedInUser } from '../../server/auth.js';
import { NOT_YET, redeemReferral, referralMe, type Reply, supabaseReferralStore } from '../../server/referral.js';
import { settingsReader } from '../../server/settings.js';

const json = ({ status, body }: Reply) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const env = (name: string) => Netlify.env.get(name) || undefined;

export default async (req: Request, context: Context) => {
  const action = context.params.action;
  if (action !== 'me' && action !== 'redeem') return json({ status: 404, body: { error: 'Not found' } });

  const url = env('SUPABASE_URL');
  const serverKey = env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serverKey) return json(action === 'me' ? NOT_YET : { status: 503, body: { error: 'Invites aren’t switched on yet.', unavailable: true } });

  const user = await signedInUser(req, url, env('SUPABASE_ANON_KEY'));
  if (!user) return json({ status: 401, body: { error: 'Sign in (Taste → Household) first.' } });

  const { referral } = await settingsReader(url, serverKey)();
  const deps = { store: supabaseReferralStore(url, serverKey), rules: referral, paused: !referral.enabled };
  if (action === 'me') return json(await referralMe(deps, user));
  const body: unknown = await req.json().catch(() => ({}));
  return json(await redeemReferral(deps, user, body));
};

export const config: Config = {
  path: '/api/referral/:action',
  method: 'POST',
};
