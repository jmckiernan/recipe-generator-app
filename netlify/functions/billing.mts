// Paying for the Individual or Family plan with Stripe (logic in server/billing.ts):
//   POST /api/billing/checkout  signed in, body { plan: "monthly"|"yearly", tier: "individual"|"family" }:
//                               returns { url } of a Stripe Checkout page
//   POST /api/billing/portal    signed in: returns { url } of the Stripe Customer Portal
//   POST /api/billing/options   signed in: the plans' prices and the free trial you'd get
//   POST /api/billing/webhook   from Stripe only: checks the signature, then sets user_plans
//
// Environment variables (Netlify → Project configuration → Environment variables,
// scope must include Functions; mark the first two secret):
//   STRIPE_SECRET_KEY      sk_test_… while testing, sk_live_… when selling for real
//   STRIPE_WEBHOOK_SECRET  whsec_… from the webhook endpoint in Stripe
//   STRIPE_PRICE_ID        price_… of the Individual plan's monthly price
//   STRIPE_PRICE_ID_YEARLY optional: price_… of the Individual yearly price (unset = monthly only)
//   STRIPE_PRICE_ID_FAMILY optional: price_… of the Family plan's monthly price (unset = no Family plan)
//   STRIPE_PRICE_ID_FAMILY_YEARLY optional: price_… of the Family plan's yearly price
//   STRIPE_TRIAL_DAYS      optional: free-trial days for first-time subscribers, e.g. 7 (unset/0 = none).
//                          Once a trial length is saved in Admin → Plans & limits, that wins.
// Admin → Billing (app_settings 'billing_options') decides which plans are offered,
// whether Checkout takes promotion codes, and the grace period after a failed payment.
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY  (already set for /api)
// Needs supabase/migrations/0009_billing.sql, and 0014_family_plan.sql before
// STRIPE_PRICE_ID_FAMILY is set (user_plans only accepts 'family' after it).

import type { Config, Context } from '@netlify/functions';
import Stripe from 'stripe';
import { signedInUser } from '../../server/auth.js';
import { settingsReader } from '../../server/settings.js';
import {
  type BillingDeps,
  billingOptions,
  chooseTrialDays,
  createCheckout,
  createPortal,
  handleWebhook,
  parsePeriod,
  parseTier,
  parseTrialDays,
  type Reply,
  supabaseBillingStore,
} from '../../server/billing.js';

const json = ({ status, body }: Reply) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const env = (name: string) => Netlify.env.get(name) || undefined;

function deps(req: Request): BillingDeps | null {
  const stripeKey = env('STRIPE_SECRET_KEY');
  const priceId = env('STRIPE_PRICE_ID');
  const url = env('SUPABASE_URL');
  const serverKey = env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY');
  if (!stripeKey || !priceId || !url || !serverKey) return null;
  return {
    stripe: new Stripe(stripeKey, { maxNetworkRetries: 2, timeout: 10_000 }),
    store: supabaseBillingStore(url, serverKey),
    priceId,
    yearlyPriceId: env('STRIPE_PRICE_ID_YEARLY'),
    familyPriceId: env('STRIPE_PRICE_ID_FAMILY'),
    familyYearlyPriceId: env('STRIPE_PRICE_ID_FAMILY_YEARLY'),
    trialDays: parseTrialDays(env('STRIPE_TRIAL_DAYS')),
    // Netlify sets URL to the site's main address; fall back to where this request came in.
    siteUrl: env('URL') ?? new URL(req.url).origin,
  };
}

export default async (req: Request, context: Context) => {
  const action = context.params.action;
  if (!['checkout', 'portal', 'options', 'webhook'].includes(action)) return json({ status: 404, body: { error: 'Not found' } });

  const d = deps(req);
  if (!d) return json({ status: 503, body: { error: 'Payments are not set up yet.' } });

  try {
    // Admin settings (cached for a minute; the defaults if they can't be read).
    const saved = await settingsReader(env('SUPABASE_URL')!, (env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY'))!)();
    d.settings = saved.billing;
    if (action === 'webhook') {
      const secret = env('STRIPE_WEBHOOK_SECRET');
      if (!secret) return json({ status: 503, body: { error: 'Payments are not set up yet.' } });
      // The signature covers the exact bytes Stripe sent, so read the body as text, unparsed.
      return json(await handleWebhook(d, await req.text(), req.headers.get('stripe-signature'), secret));
    }

    // Who is paying comes from their Supabase login, never from the request body.
    const user = await signedInUser(req, env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'));
    if (!user) return json({ status: 401, body: { error: 'Sign in (Taste → Household) to upgrade.' } });
    // The trial length saved in Admin wins over STRIPE_TRIAL_DAYS.
    d.trialDays = chooseTrialDays(saved.trialDays, env('STRIPE_TRIAL_DAYS'));
    if (action === 'options') return json(await billingOptions(d, user));
    if (action === 'portal') return json(await createPortal(d, user));
    // The app names a period and a plan; the price id is picked on the server.
    const body: unknown = await req.json().catch(() => ({}));
    return json(await createCheckout(d, user, parsePeriod(body), parseTier(body)));
  } catch (e) {
    console.error(`billing ${action} failed`, e);
    return json({ status: 500, body: { error: 'Something went wrong with payments. Try again in a minute.' } });
  }
};

export const config: Config = {
  path: '/api/billing/:action',
  method: 'POST',
};
