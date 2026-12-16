// Write generated recipes to the recipe_bank table with the service_role key.
// SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) come from the environment; the key
// stays on your machine and never goes in the app.

import { createClient } from '@supabase/supabase-js';
import type { BankEntry } from './validate';
import type { AiDraft } from './fromAi';
import type { BabyTable } from './baby';

export type BankStatus = 'draft' | 'published' | 'retired';

/** One row of the bank, without its recipe. */
export interface BankRowInfo {
  id: string;
  title: string;
  status: BankStatus;
  origin: string;
}

export interface BankTable {
  statuses(ids: string[]): Promise<Map<string, BankStatus>>;
  /** Every row's id, title, status and origin (no recipes): what's in the bank already. */
  allRows(): Promise<BankRowInfo[]>;
  insert(rows: { entry: BankEntry; origin: string }[]): Promise<void>;
  updateRecipe(entry: BankEntry): Promise<void>;
  publish(ids: string[]): Promise<number>;
  drafts(origin: string): Promise<string[]>;
  /** Recipes the app's AI wrote for people, waiting as drafts. */
  aiDrafts(): Promise<AiDraft[]>;
  /** Delete rows that are still drafts (never published ones). */
  deleteDrafts(ids: string[]): Promise<number>;
}

/**
 * supabase-js also copies the key into `Authorization: Bearer`. Drop that copy
 * so only `apikey` carries it: Supabase accepts this for both the legacy
 * service_role key and sb_secret_ keys, and a key stored as a network secret
 * (injected into `apikey` by a proxy) then works too.
 */
export function apikeyOnly(key: string, base: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    if (headers.get('authorization') === `Bearer ${key}`) headers.delete('authorization');
    return base(input, { ...init, headers });
  };
}

const CHUNK = 200;
/** Ids per filter: they go in the URL, so keep it well under URL length limits. */
const IN_CHUNK = 100;
/**
 * Rows per read. The Supabase API returns at most 1,000 rows a response
 * whatever .limit() asks for, so anything that can be bigger reads in pages.
 */
export const PAGE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Every row of a query, read PAGE rows at a time. The query must have a stable order. */
export async function allPages<T>(page: (from: number, to: number) => Page<T>, size = PAGE): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < size) return out;
  }
}

/** A Supabase client with the service key, from SUPABASE_URL and SUPABASE_SECRET_KEY. */
function bankClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY (Supabase → Project Settings → API Keys).');
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: apikeyOnly(key) },
  });
}

const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};

/**
 * Writes Baby-friendly reviews (baby.ts) into published recipes. Only a row that is
 * still published and hasn't changed since it was read is written; anything else
 * is left alone and reported. The update stamps updated_at, so phones re-download it.
 */
export function supabaseBabyTable(): BabyTable {
  const sb = bankClient();
  return {
    async setBaby(w) {
      const { data, error } = await sb
        .from('recipe_bank')
        .update({ recipe: w.recipe })
        .eq('id', w.id)
        .eq('status', 'published')
        .eq('updated_at', w.updatedAt)
        .select('id');
      fail(error);
      return (data?.length ?? 0) > 0;
    },
  };
}

export function supabaseBankTable(): BankTable {
  const sb = bankClient();
  return {
    async statuses(ids) {
      const out = new Map<string, BankStatus>();
      for (let i = 0; i < ids.length; i += IN_CHUNK) {
        const { data, error } = await sb.from('recipe_bank').select('id, status').in('id', ids.slice(i, i + IN_CHUNK));
        fail(error);
        for (const r of data ?? []) out.set(r.id as string, r.status as BankStatus);
      }
      return out;
    },
    async allRows() {
      const rows = await allPages((from, to) => sb.from('recipe_bank').select('id, title, status, origin').order('id').range(from, to));
      return rows as BankRowInfo[];
    },
    async insert(rows) {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const { error } = await sb.from('recipe_bank').insert(
          rows.slice(i, i + CHUNK).map(({ entry, origin }) => ({
            id: entry.id,
            recipe: entry.recipe,
            status: 'draft',
            variant_of: entry.variant_of,
            variant: entry.variant,
            origin,
          })),
        );
        fail(error);
      }
    },
    async updateRecipe(entry) {
      const { error } = await sb.from('recipe_bank').update({ recipe: entry.recipe }).eq('id', entry.id);
      fail(error);
    },
    async publish(ids) {
      let n = 0;
      for (let i = 0; i < ids.length; i += IN_CHUNK) {
        const { data, error } = await sb
          .from('recipe_bank')
          .update({ status: 'published' })
          .in('id', ids.slice(i, i + IN_CHUNK))
          .eq('status', 'draft')
          .select('id');
        fail(error);
        n += data?.length ?? 0;
      }
      return n;
    },
    async drafts(origin) {
      const rows = await allPages((from, to) =>
        sb.from('recipe_bank').select('id').eq('status', 'draft').eq('origin', origin).order('id').range(from, to),
      );
      return rows.map((r) => r.id as string);
    },
    async aiDrafts() {
      const rows = await allPages((from, to) =>
        sb
          .from('recipe_bank')
          .select('id, recipe')
          .eq('status', 'draft')
          .eq('origin', 'ai-request')
          .order('created_at')
          .order('id')
          .range(from, to),
      );
      return rows as AiDraft[];
    },
    async deleteDrafts(ids) {
      let n = 0;
      for (let i = 0; i < ids.length; i += IN_CHUNK) {
        const { data, error } = await sb
          .from('recipe_bank')
          .delete()
          .in('id', ids.slice(i, i + IN_CHUNK))
          .eq('status', 'draft')
          .select('id');
        fail(error);
        n += data?.length ?? 0;
      }
      return n;
    },
  };
}
