// Admin → People → an account: its switches (tester, blocked from AI) and deleting it;
// Admin → Features: the list of testers. The switches go through admin-only database
// functions (supabase/migrations/0018_admin_accounts.sql) that check app_admins and log
// each change. Deleting goes through the server (POST /api/admin/delete-account), which
// also cancels their Stripe subscription with keys the app never sees.

import { adminError, client } from './adminControls';
import { adminRequest } from './adminBilling';
import type { AdminAccountFlags, DeleteResult, TesterRow } from '../domain/adminAccounts';

export const RUN_0018 = 'This needs the newest database update: run supabase/migrations/0018_admin_accounts.sql in the Supabase SQL Editor, then try again.';

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw adminError(error, RUN_0018);
  return data as T;
}

/** One account's switches, the note, and who changed them last. */
export const accountFlags = (id: string) => rpc<AdminAccountFlags>('admin_account_flags', { p_user: id });

/** Change one account's switches; what's left out stays as it is. */
export const setAccountFlags = (id: string, change: { tester?: boolean; aiBlocked?: boolean; note?: string }) =>
  rpc<{ tester: boolean; ai_blocked: boolean; note: string }>('admin_set_account_flags', {
    p_user: id,
    p_tester: change.tester ?? null,
    p_ai_blocked: change.aiBlocked ?? null,
    p_note: change.note ?? null,
  });

/** Accounts marked as testers (admins count without being listed). */
export const listTesters = () => rpc<TesterRow[] | null>('admin_testers').then((r) => r ?? []);

/** Delete the account for good (see server/adminAccounts.ts for each step). */
export const deleteAccount = (id: string, confirm: string, deleteStripeCustomer: boolean) =>
  adminRequest<DeleteResult>('delete-account', { method: 'POST', body: JSON.stringify({ user: id, confirm, deleteStripeCustomer }) });
