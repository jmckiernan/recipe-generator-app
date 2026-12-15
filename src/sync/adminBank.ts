// What Admin → Recipe bank reads and changes in Supabase. Reading uses the admin's
// read policy on recipe_bank (drafts included); every change goes through an
// admin-only function that also writes the activity log
// (supabase/migrations/0017_admin_recipe_bank.sql). Phones only ever read the bank.

import type { BankLink, BankListRow, BankOrigin, BankRow, BankStatus, BankSummary } from '../domain/adminBank';
import { looksLikeId, titlePattern } from '../domain/adminBank';
import { adminError, client } from './adminControls';

export const RUN_0017 =
  'This needs the newest database update: run supabase/migrations/0017_admin_recipe_bank.sql in the Supabase SQL Editor, then try again.';

const fail = (e: { code?: string; message: string }) => adminError(e, RUN_0017);

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw fail(error);
  return data as T;
}

const LIST_COLUMNS = 'id, title, status, origin, variant_of, variant, kind, cuisine, minutes, servings, kcal, protein_g, main_protein, updated_at, created_at';

export const BANK_PAGE = 30;

export interface BankQuery {
  text: string;
  status: BankStatus | 'all';
  origin: BankOrigin | 'all';
  /** Leave out the quick and high-protein versions. */
  mainOnly: boolean;
}

export const bankSummary = () => rpc<BankSummary>('admin_bank_summary');

/** One page of matches, most recently changed first, and how many match in all. */
export async function searchBank(q: BankQuery, page = 0): Promise<{ rows: BankListRow[]; total: number }> {
  let query = client().from('recipe_bank').select(LIST_COLUMNS, { count: 'exact' });
  const text = q.text.trim();
  if (text) {
    // An id has only letters, digits and dashes, so it's safe inside or(…).
    query = looksLikeId(text)
      ? query.or(`title.ilike.${titlePattern(text)},id.ilike.%${text.toLowerCase()}%`)
      : query.ilike('title', titlePattern(text));
  }
  if (q.status !== 'all') query = query.eq('status', q.status);
  if (q.origin !== 'all') query = query.eq('origin', q.origin);
  if (q.mainOnly) query = query.is('variant_of', null);
  const { data, error, count } = await query
    .order('updated_at', { ascending: false })
    .order('id')
    .range(page * BANK_PAGE, page * BANK_PAGE + BANK_PAGE - 1);
  if (error) throw fail(error);
  return { rows: (data ?? []) as BankListRow[], total: count ?? 0 };
}

/** One recipe with its versions (or its main recipe); null when there's no such row you can see. */
export async function bankRecipe(id: string): Promise<{ row: BankRow; versions: BankLink[]; main: BankLink | null } | null> {
  const sb = client();
  const { data, error } = await sb.from('recipe_bank').select(`${LIST_COLUMNS}, recipe, tags`).eq('id', id).maybeSingle();
  if (error) throw fail(error);
  if (!data) return null;
  const row = data as BankRow;
  const [versions, main] = await Promise.all([
    row.variant_of
      ? Promise.resolve({ data: [], error: null })
      : sb.from('recipe_bank').select('id, title, status, variant').eq('variant_of', id).order('id'),
    row.variant_of
      ? sb.from('recipe_bank').select('id, title, status, variant').eq('id', row.variant_of).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (versions.error) throw fail(versions.error);
  if (main.error) throw fail(main.error);
  return { row, versions: (versions.data ?? []) as BankLink[], main: (main.data as BankLink | null) ?? null };
}

/** Publish (or bring back) or retire. Returns the ids that changed. */
export const setBankStatus = (id: string, status: 'published' | 'retired') =>
  rpc<{ status: string; changed: string[] }>('admin_bank_set_status', { p_id: id, p_status: status });

/** Save an edited recipe. The database checks it and drops the baby review if ingredients or steps changed. */
export const updateBankRecipe = (id: string, recipe: Record<string, unknown>) =>
  rpc<{ changed: string[]; baby_review_dropped: boolean; recipe: Record<string, unknown> }>('admin_bank_update', {
    p_id: id,
    p_recipe: recipe,
  });

/** Delete a draft and its draft versions. Returns the ids deleted. */
export const deleteBankDraft = (id: string) => rpc<{ deleted: string[] }>('admin_bank_delete_draft', { p_id: id });
