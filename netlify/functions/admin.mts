// The owner's Admin screen, server side (logic in server/adminStats.ts and server/adminBilling.ts):
//   GET  /api/admin/stats             sign-ups, daily active people, AI requests and estimated
//                                     cost, plans, households and recipe bank size, STRIPE_TRIAL_DAYS
//   GET  /api/admin/revenue           monthly recurring revenue, subscriptions, trials, churn,
//                                     money collected, failed payments and who is set to cancel
//                                     (from Stripe; ?fresh=1 skips the 2-minute cache)
//   GET  /api/admin/billing           the Stripe setup (whether each key is set, never the key)
//                                     and the promotion codes
//   GET  /api/admin/payments?user=ID  one person's payments, for support
//   POST /api/admin/promo             make a promotion code, or turn one on or off (logged)
//   POST /api/admin/delete-account    delete one account: cancels their Stripe subscription,
//                                     takes them out of their household, deletes the sign-in
//                                     (logged; server/adminAccounts.ts, needs 0019)
// Only for accounts listed in public.app_admins, checked here on every request; everyone
// else gets 401 / 403. Everything else on the Admin screen talks to Supabase directly: the
// database checks is_admin() itself (migrations 0005 and 0016).
//
// Uses the env vars /api and /api/billing already have (Netlify → Project configuration →
// Environment variables, scope must include Functions):
//   SUPABASE_URL, SUPABASE_ANON_KEY  to check the caller's login token
//   SUPABASE_SECRET_KEY              to read app_admins and the counts, and to write the
//                                    activity log (server only, secret; SUPABASE_SERVICE_ROLE_KEY
//                                    is read too, as an older name)
//   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_ID, STRIPE_PRICE_ID_YEARLY,
//   STRIPE_TRIAL_DAYS                for the revenue and billing pages (see billing.mts)
// No new env var.

import type { Config, Context } from '@netlify/functions';
import Stripe from 'stripe';
import { type BillingAction, handleAdminBilling } from '../../server/adminBilling.js';
import { handleDeleteAccount } from '../../server/adminAccounts.js';
import { handleAdminStats } from '../../server/adminStats.js';
import { aiModelFor } from '../../server/aiModels.js';
import { parseTrialDays } from '../../server/billing.js';

const env = (name: string) => Netlify.env.get(name) || undefined;
const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

const GET_ACTIONS = new Set(['stats', 'revenue', 'billing', 'payments']);
const POST_ACTIONS = new Set(['promo', 'delete-account']);

export default async (req: Request, context: Context) => {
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
  try {
    if (action === 'stats') {
      // Shown under Admin → Plans & limits: the trial until one is saved there.
      // The models the AI features use when Admin → AI picks none (from AI_MODEL_* here).
      const aiModels = { recipes: aiModelFor('recipes'), reading: aiModelFor('reading') };
      // Only whether the Brave Search key is set, for Admin → Features; never the key.
      const braveSearchKey = Boolean(env('BRAVE_SEARCH_API_KEY'));
      const { status, body } = await handleAdminStats(req, { ...supabase, stripeTrialDays: trialEnvDays, aiModels, braveSearchKey });
      return json(status, body);
    }
    const stripeKey = env('STRIPE_SECRET_KEY');
    if (action === 'delete-account') {
      const stripe = stripeKey ? new Stripe(stripeKey, { maxNetworkRetries: 1, timeout: 8_000 }) : null;
      const { status, body } = await handleDeleteAccount(req, { ...supabase, stripe });
      return json(status, body);
    }
    const { status, body } = await handleAdminBilling(req, action as BillingAction, {
      ...supabase,
      stripe: stripeKey ? new Stripe(stripeKey, { maxNetworkRetries: 1, timeout: 8_000 }) : null,
      stripeKey,
      webhookSecretSet: Boolean(env('STRIPE_WEBHOOK_SECRET')),
      priceId: env('STRIPE_PRICE_ID'),
      yearlyPriceId: env('STRIPE_PRICE_ID_YEARLY'),
      familyPriceId: env('STRIPE_PRICE_ID_FAMILY'),
      familyYearlyPriceId: env('STRIPE_PRICE_ID_FAMILY_YEARLY'),
      trialEnvDays,
      // Netlify sets URL to the site's main address: where Stripe's webhook should point.
      siteUrl: env('URL'),
    });
    return json(status, body);
  } catch (e) {
    console.error(`admin ${action} failed`, e);
    return json(500, { error: 'Something went wrong on the server. Try again in a minute.' });
  }
};

export const config: Config = {
  path: '/api/admin/:action',
  method: ['GET', 'POST'],
};
