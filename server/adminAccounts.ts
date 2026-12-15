// Admin → People → an account → Delete account (netlify/functions/admin.mts):
//   POST /api/admin/delete-account  { user, confirm, deleteStripeCustomer? }
//
// In this order, stopping at the first thing that fails:
// 1. The caller must be in app_admins (checked here, never cached), and can't delete
//    their own account or another admin's.
// 2. `confirm` must be the account's email as Supabase has it (or its id if it has no
//    email), so a slip of the finger can't delete the wrong person.
// 3. Stripe: every subscription of theirs that's still running is cancelled now, so
//    they're never charged again (no refund: that's done in Stripe). With
//    deleteStripeCustomer, the Stripe customer goes too (their card and email in Stripe;
//    past payments stay in Stripe's reports). If their billing row can't be read, or
//    Stripe can't be reached, nothing is deleted.
// 4. delete_account_prepare() (0019): out of their household, which goes with its shared
//    food if they were the last one in it.
// 5. Supabase Auth deletes the sign-in, and the rows that belong to the account go with
//    it (plans, usage, invites, switches). AI cost records stay, without the account.
// 6. The activity log gets an entry, without their email.
//
// Everything outside is passed in, so tests use fakes.

import type Stripe from 'stripe';
import { signedInUser } from './auth.js';
import { type ActivityWriter, type Page, type Reply, supabaseActivityWriter } from './adminBilling.js';
import { isAdmin, ReadError, supabaseReader } from './adminStats.js';
import { supabaseHeaders } from './supabaseKey.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRIPE_CUSTOMER = /^cus_[A-Za-z0-9]{1,250}$/;

/** Subscription states that can still charge someone. */
const ENDED = new Set(['canceled', 'incomplete_expired']);
export const stillRunning = (status: string | null | undefined) => !!status && !ENDED.has(status);

export const RUN_0019 = 'Run supabase/migrations/0019_admin_accounts.sql in the Supabase SQL Editor first, then try again.';

// ---------- What it talks to ----------

/** The parts of Stripe used here (a real `new Stripe(key)` fits). */
export interface DeleteStripeApi {
  subscriptions: {
    list(params: Stripe.SubscriptionListParams): Promise<Page<Stripe.Subscription>>;
    cancel(id: string): Promise<Stripe.Subscription>;
  };
  customers: { del(id: string): Promise<unknown> };
}

export interface PrepareResult {
  found: boolean;
  household_left?: boolean;
  household_removed?: boolean;
  members_left?: number;
}

/** Supabase, with the server's secret key. */
export interface AccountsBackend {
  /** The account as Supabase Auth has it; null when there's no such account. */
  authUser(id: string): Promise<{ id: string; email: string | null } | null>;
  isAdmin(id: string): Promise<boolean>;
  /**
   * Their row in billing_customers: null if they never started a checkout, or before the
   * table exists (0009). Throws on any other failure, so nobody is deleted while they
   * may still be paying.
   */
  billingRow(id: string): Promise<{ stripe_customer_id: string; subscription_status: string | null } | null>;
  /** delete_account_prepare() from 0019. Throws MissingMigrationError before 0019 is run. */
  prepare(id: string): Promise<PrepareResult>;
  deleteAuthUser(id: string): Promise<void>;
}

export class MissingMigrationError extends Error {}

export function supabaseAccountsBackend(url: string, secretKey: string, fetcher: typeof fetch = fetch): AccountsBackend {
  const base = url.replace(/\/$/, '');
  // As for Stats' sign-up list: a secret key (sb_secret_…) goes in `apikey` only, a legacy key in both.
  const headers = supabaseHeaders(secretKey);
  const call = (path: string, init: RequestInit = {}) =>
    fetcher(`${base}${path}`, { ...init, headers: { ...headers, ...(init.headers as object) }, signal: AbortSignal.timeout(10_000) });
  const failed = async (res: Response, what: string) => new Error(`${what} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const reader = supabaseReader(url, secretKey, fetcher);

  return {
    async authUser(id) {
      const res = await call(`/auth/v1/admin/users/${id}`);
      if (res.status === 404) return null;
      if (!res.ok) throw await failed(res, 'auth user');
      const u = (await res.json()) as { id?: string; email?: string | null };
      return u.id ? { id: u.id, email: u.email ?? null } : null;
    },
    isAdmin: (id) => isAdmin(reader, id),
    async billingRow(id) {
      try {
        const rows = await reader.rows<{ stripe_customer_id: string; subscription_status: string | null }>(
          'billing_customers',
          `select=stripe_customer_id,subscription_status&user_id=eq.${id}&limit=1`,
        );
        return rows[0] ?? null;
      } catch (e) {
        // Billing was never set up here (before 0009): nobody has a subscription.
        if (e instanceof ReadError && e.missing) return null;
        throw e;
      }
    },
    async prepare(id) {
      const res = await call('/rest/v1/rpc/delete_account_prepare', { method: 'POST', body: JSON.stringify({ p_user: id }) });
      if (!res.ok) {
        const text = await res.text();
        if (res.status === 404 || /PGRST202|42883/.test(text)) throw new MissingMigrationError(RUN_0019);
        throw new Error(`delete_account_prepare ${res.status}: ${text.slice(0, 200)}`);
      }
      return (await res.json()) as PrepareResult;
    },
    async deleteAuthUser(id) {
      const res = await call(`/auth/v1/admin/users/${id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw await failed(res, 'auth delete');
    },
  };
}

// ---------- Stripe ----------

const stripeMessage = (e: unknown): string | null => {
  if (!e || typeof e !== 'object') return null;
  const o = e as { type?: unknown; message?: unknown };
  return typeof o.type === 'string' && o.type.startsWith('Stripe') && typeof o.message === 'string' ? o.message : null;
};

/** Cancel every subscription of this customer that can still charge them. Returns the ids cancelled. */
export async function cancelRunning(stripe: DeleteStripeApi, customerId: string): Promise<string[]> {
  const cancelled: string[] = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < 10; page++) {
    const list = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) });
    for (const sub of list.data) {
      if (!stillRunning(sub.status)) continue;
      await stripe.subscriptions.cancel(sub.id);
      cancelled.push(sub.id);
    }
    if (!list.has_more || !list.data.length) break;
    startingAfter = list.data[list.data.length - 1].id;
  }
  return cancelled;
}

// ---------- The request ----------

export interface AccountsDeps {
  supabaseUrl?: string;
  anonKey?: string;
  secretKey?: string;
  /** Null when STRIPE_SECRET_KEY isn't set. */
  stripe: DeleteStripeApi | null;
  fetcher?: typeof fetch;
  backend?: AccountsBackend;
  log?: ActivityWriter;
}

export interface DeleteInput {
  user: string;
  confirm: string;
  deleteStripeCustomer: boolean;
}

export function parseDeleteInput(body: unknown): DeleteInput | null {
  const o = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  if (typeof o.user !== 'string' || !UUID.test(o.user) || typeof o.confirm !== 'string') return null;
  return { user: o.user.toLowerCase(), confirm: o.confirm, deleteStripeCustomer: o.deleteStripeCustomer === true };
}

/** Does what was typed match the account? Its email (any case, spaces trimmed), or its id when it has none. */
export function confirmMatches(typed: string, account: { id: string; email: string | null }): boolean {
  const t = typed.trim().toLowerCase();
  return t !== '' && t === (account.email ? account.email.trim().toLowerCase() : account.id.toLowerCase());
}

export async function handleDeleteAccount(req: Request, deps: AccountsDeps): Promise<Reply> {
  const fetcher = deps.fetcher ?? fetch;
  const caller = await signedInUser(req, deps.supabaseUrl, deps.anonKey, fetcher);
  if (!caller) return { status: 401, body: { error: 'Sign in with your admin account first.' } };
  if (!deps.supabaseUrl || !deps.secretKey) return { status: 503, body: { error: 'Admin needs SUPABASE_SECRET_KEY on the server.' } };
  const backend = deps.backend ?? supabaseAccountsBackend(deps.supabaseUrl, deps.secretKey, fetcher);
  if (!(await backend.isAdmin(caller.id))) return { status: 403, body: { error: 'Only the app’s admin can do this.' } };

  const input = parseDeleteInput(await req.json().catch(() => null));
  if (!input) return { status: 400, body: { error: 'Which account, and type their email to confirm.' } };
  if (input.user === caller.id.toLowerCase()) return { status: 400, body: { error: 'You can’t delete your own account here.' } };

  const account = await backend.authUser(input.user);
  if (!account) return { status: 404, body: { error: 'There’s no account with that id (it may be deleted already).' } };
  if (!confirmMatches(input.confirm, account)) {
    return { status: 400, body: { error: account.email ? 'Type their email exactly to confirm.' : 'Type their account id exactly to confirm.' } };
  }
  if (await backend.isAdmin(account.id)) {
    return { status: 400, body: { error: 'That’s an admin account. Remove it from app_admins in the Supabase SQL Editor first.' } };
  }

  // Stripe first: if that fails, nothing else has changed.
  let cancelled: string[] = [];
  let customerDeleted = false;
  let billing: Awaited<ReturnType<AccountsBackend['billingRow']>>;
  try {
    billing = await backend.billingRow(account.id);
  } catch (e) {
    // Can't tell whether they're still paying: stop before anything changes.
    console.error('admin delete account: billing row', e);
    return { status: 502, body: { error: 'Couldn’t check their billing, so the account wasn’t deleted. Try again in a minute.' } };
  }
  const customerId = billing && STRIPE_CUSTOMER.test(billing.stripe_customer_id) ? billing.stripe_customer_id : null;
  if (customerId) {
    if (!deps.stripe) {
      if (stillRunning(billing?.subscription_status) || input.deleteStripeCustomer) {
        return {
          status: 503,
          body: { error: 'They have a Stripe subscription, but Stripe isn’t connected here (STRIPE_SECRET_KEY). Cancel it in Stripe first, then try again.' },
        };
      }
    } else {
      try {
        cancelled = await cancelRunning(deps.stripe, customerId);
        if (input.deleteStripeCustomer) {
          await deps.stripe.customers.del(customerId);
          customerDeleted = true;
        }
      } catch (e) {
        console.error('admin delete account: Stripe', e);
        const msg = stripeMessage(e);
        const done = cancelled.length ? ` ${cancelled.length} subscription${cancelled.length === 1 ? ' was' : 's were'} cancelled already.` : '';
        return { status: 502, body: { error: `Couldn’t finish in Stripe${msg ? `: ${msg}` : '.'} The account wasn’t deleted.${done}` } };
      }
    }
  }

  let prepared: PrepareResult;
  try {
    prepared = await backend.prepare(account.id);
  } catch (e) {
    if (e instanceof MissingMigrationError) return { status: 503, body: { error: e.message } };
    throw e;
  }
  try {
    await backend.deleteAuthUser(account.id);
  } catch (e) {
    console.error('admin delete account: auth', e);
    return { status: 502, body: { error: 'They’re out of their household, but Supabase didn’t delete the sign-in. Try again in a minute.' } };
  }

  const detail = {
    subscriptions_cancelled: cancelled.length,
    stripe_customer_deleted: customerDeleted,
    household_left: prepared.household_left === true,
    household_removed: prepared.household_removed === true,
    members_left: prepared.members_left ?? 0,
  };
  const log = deps.log ?? supabaseActivityWriter(deps.supabaseUrl, deps.secretKey, fetcher);
  await log({ actorId: caller.id, action: 'delete_account', target: account.id, detail });
  return { status: 200, body: { deleted: true, ...detail } };
}
