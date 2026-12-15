// Admin → People → an account: its switches and deleting it. The shapes the database
// functions (supabase/migrations/0019_admin_accounts.sql) and the server
// (server/adminAccounts.ts) send back, and what deleting will do, in plain English.
// Pure, so it's tested without Supabase. Admin stays in English.

import type { UserDetail } from './adminUsers';

/** admin_account_flags(). */
export interface AdminAccountFlags {
  tester: boolean;
  ai_blocked: boolean;
  /** The admin's own note; the person never sees it. */
  note: string;
  updated_at: string | null;
  updated_by_email: string | null;
}

/** One row of admin_testers(). */
export interface TesterRow {
  id: string;
  email: string | null;
  since: string;
}

/** What POST /api/admin/delete-account did. */
export interface DeleteResult {
  deleted: true;
  subscriptions_cancelled: number;
  stripe_customer_deleted: boolean;
  household_left: boolean;
  household_removed: boolean;
  members_left: number;
}

/** Subscription states that can still charge someone (as the server counts them). */
export const stillRunning = (status: string | null | undefined) => !!status && status !== 'canceled' && status !== 'incomplete_expired';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What deleting this account will do, one line each, for the confirm step. */
export function deleteEffects(d: Pick<UserDetail, 'billing' | 'household' | 'id'> & Partial<Pick<UserDetail, 'plan_status'>>): string[] {
  const lines = ['Their sign-in is deleted: they can’t sign in with it again (they can make a new account).'];
  const b = d.billing;
  if (b && stillRunning(b.subscription_status)) {
    lines.push(`Their Stripe subscription (${(b.subscription_status ?? '').replace(/_/g, ' ')}) is cancelled now, so they’re never charged again. No refund: refunds are made in Stripe.`);
    if (d.plan_status?.plan === 'family' && d.plan_status.source === 'own') {
      lines.push('It pays for their household’s Family plan: everyone else in it goes back to free, unless one of them pays.');
    }
  } else if (b) {
    lines.push('Their past payments stay in Stripe.');
  }
  const h = d.household;
  if (h) {
    const others = h.members.filter((m) => m.user_id !== d.id).length;
    lines.push(
      others === 0
        ? `Their household “${h.name}” is deleted, with its shared food, shopping list and recipes (no one else is in it).`
        : `They leave the household “${h.name}”. The ${plural(others, 'other member')} keep${others === 1 ? 's' : ''} it and its shared food; nights they were cooking go back to “anyone”.`,
    );
  }
  lines.push(
    'Their plan, paid time you gave, invite code and rewards, usage counts and switches are deleted. What their AI requests cost stays in Stats, without the account.',
    'Food, recipes and settings saved on their own phone stay on that phone.',
  );
  return lines;
}

/** One line for after it's done. */
export function deletedText(r: DeleteResult): string {
  const parts = ['Deleted.'];
  if (r.subscriptions_cancelled) parts.push(`${plural(r.subscriptions_cancelled, 'Stripe subscription')} cancelled.`);
  if (r.stripe_customer_deleted) parts.push('The Stripe customer was deleted too.');
  if (r.household_removed) parts.push('Their household was deleted (no one else was in it).');
  else if (r.household_left) parts.push(`They left their household; ${plural(r.members_left, 'member')} still in it.`);
  return parts.join(' ');
}
