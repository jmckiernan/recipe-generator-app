// Download the shared recipe bank (supabase/migrations/0007_recipe_bank.sql) to the phone.
//
// - Download only: phones never write to the bank.
// - Works signed out: published recipes are readable with the anon key.
// - Asks for rows changed since the last download, by the server's updated_at.
//   Retired rows come down too, so the phone can drop them.
// - Every row is checked before it's stored; a bad row is skipped, not fatal.
//
// No Supabase or expo-sqlite imports at runtime, so tests run it on Node's SQLite
// with a fake server.

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { normalizeName } from '../domain/normalize';
import type { Recipe } from '../domain/types';
import { EPOCH, MissingTableError } from './engine';
import type { Db } from './localStore';
import { inTransaction } from '../db/transaction';

/** A row as the server sends it. */
export interface BankRow {
  id: string;
  recipe: unknown;
  status: 'published' | 'retired';
  variant_of: string | null;
  variant: string | null;
  updated_at: string;
}

export interface BankRemote {
  /** Rows with updated_at > since, oldest first, at most `limit`. */
  changedSince(since: string, limit: number): Promise<BankRow[]>;
}

const PAGE = 500;
/**
 * Re-read this far back each time. Our tools load the bank in batches; a batch
 * can commit a little after its rows were stamped. Re-reading is cheap and merging
 * is idempotent.
 */
const OVERLAP_MS = 10 * 60_000;
/** How often the app asks for changes. The bank changes when we publish, not by the minute. */
export const BANK_CHECK_EVERY_MS = 6 * 60 * 60_000;

const CURSOR_KEY = 'bank_cursor';
const CHECKED_KEY = 'bank_checked_at';
const FIELDS_KEY = 'bank_fields';
/**
 * Bump when the app starts keeping a recipe field it used to drop (BankRecipe strips
 * fields it doesn't know). The next check then downloads the whole bank once, so rows
 * already on the phone get the field too. 2: the baby-friendly review (recipe.baby), and
 * the ingredients' `contains` and `brand`, added before this number existed.
 */
export const BANK_FIELDS = 2;

const Ingredient = z.object({
  name: z.string().trim().min(1),
  use: z.enum(['all', 'half', 'some']),
  optional: z.boolean().optional(),
  amount: z.string().optional(),
  // What a packaged product hides ("pesto" → pine nut): the allergy filter reads it.
  contains: z.array(z.string()).optional(),
  brand: z.string().optional(),
});

const BankRecipe = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1),
  minutes: z.number().positive(),
  kind: z.enum(['assembly', 'recipe']).default('recipe'),
  cuisine: z.string().optional(),
  tags: z.array(z.string()).default([]),
  ingredients: z.array(Ingredient).min(1),
  steps: z.array(z.string().min(1)).min(1),
  servings: z.number().positive().optional(),
  activeMinutes: z.number().nonnegative().optional(),
  nutrition: z
    .object({ kcal: z.number(), protein: z.number(), carbs: z.number(), fat: z.number() })
    .optional(),
  mainProtein: z.string().optional(),
  variantOf: z.string().optional(),
  variant: z.enum(['quick', 'high-protein']).optional(),
  why: z.string().optional(),
  sourceUrl: z.string().optional(),
  copycat: z
    .object({ restaurant: z.string(), dish: z.string(), savingsPerServing: z.number() })
    .optional(),
  // The one-time baby-friendly review (scripts/recipe-bank/baby.ts). A bad one is
  // dropped, not the recipe: the app's own rules still decide without it.
  baby: z
    .object({
      ok: z.boolean(),
      tips: z.array(z.string().trim().min(1)).optional(),
      tipsEs: z.array(z.string().trim().min(1)).optional(),
    })
    .optional()
    .catch(undefined),
});

/** Check a server row's recipe and put it in the app's shape. Undefined if it's unusable. */
export function parseBankRecipe(row: BankRow): Recipe | undefined {
  const parsed = BankRecipe.safeParse(row.recipe);
  if (!parsed.success || parsed.data.id !== row.id) return undefined;
  const r = parsed.data;
  return {
    ...r,
    // The matcher compares normalized names ("onions" → "onion").
    ingredients: r.ingredients.map((i) => ({ ...i, name: normalizeName(i.name) })),
    mainProtein: r.mainProtein ? normalizeName(r.mainProtein) : undefined,
    source: 'bank',
  };
}

/**
 * Why phones would skip this recipe, in a few words; undefined when they'd take it.
 * Admin checks an edit with this before saving (the database checks less).
 */
export function bankRecipeProblem(id: string, recipe: unknown): string | undefined {
  const parsed = BankRecipe.safeParse(recipe);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? issue.path.join('.') : 'the recipe';
    return `${where}: ${issue?.message ?? 'not readable'}`;
  }
  return parsed.data.id === id ? undefined : `its id is "${parsed.data.id}", not "${id}"`;
}

/**
 * Rows saved per transaction. Anything else the app saves meanwhile waits for the
 * open one (src/db/transaction.ts), so it's kept short.
 */
const SAVE_BATCH = 100;

/** Store server rows. Returns how many local rows changed. */
export async function applyBankRows(db: Db, rows: BankRow[]): Promise<number> {
  let changed = 0;
  for (let start = 0; start < rows.length; start += SAVE_BATCH) {
    changed += await saveBatch(db, rows.slice(start, start + SAVE_BATCH));
  }
  return changed;
}

async function saveBatch(db: Db, rows: BankRow[]): Promise<number> {
  let changed = 0;
  await inTransaction(db, async (tx) => {
    for (const row of rows) {
      const recipe = row.status === 'published' ? parseBankRecipe(row) : undefined;
      if (!recipe) {
        // Retired, or a row we can't use: make sure we don't keep an old copy.
        const r = await tx.runAsync('DELETE FROM bank_recipes WHERE id = ?', row.id);
        changed += r.changes;
        continue;
      }
      // Rows re-read because of the overlap are unchanged: leave them, and don't count them.
      // A row that's the same on the server but reads differently now (a field this
      // version keeps, see BANK_FIELDS) is a change.
      const r = await tx.runAsync(
        `INSERT INTO bank_recipes (id, json, variant_of, variant, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET json = excluded.json, variant_of = excluded.variant_of,
           variant = excluded.variant, updated_at = excluded.updated_at
         WHERE bank_recipes.updated_at <> excluded.updated_at OR bank_recipes.json <> excluded.json`,
        row.id,
        JSON.stringify(recipe),
        recipe.variantOf ?? null,
        recipe.variant ?? null,
        row.updated_at,
      );
      changed += r.changes;
    }
  });
  return changed;
}

export interface BankRecipes {
  /** Main recipes: these go into suggestions. */
  recipes: Recipe[];
  /** Ready-made versions, by id. Opened from their main recipe, not suggested on their own. */
  variants: Map<string, Recipe>;
}

export async function listBankRecipes(db: Db): Promise<BankRecipes> {
  const rows = await db.getAllAsync<{ json: string; variant_of: string | null }>(
    'SELECT json, variant_of FROM bank_recipes ORDER BY id',
  );
  const recipes: Recipe[] = [];
  const variants = new Map<string, Recipe>();
  for (const row of rows) {
    const r = JSON.parse(row.json) as Recipe;
    if (row.variant_of) variants.set(r.id, r);
    else recipes.push(r);
  }
  return { recipes, variants };
}

/** When each main bank recipe last changed on the server, by id (for "New this week"). */
export async function listBankUpdatedAt(db: Db): Promise<Map<string, string>> {
  const rows = await db.getAllAsync<{ id: string; updated_at: string }>(
    'SELECT id, updated_at FROM bank_recipes WHERE variant_of IS NULL',
  );
  return new Map(rows.map((r) => [r.id, r.updated_at]));
}

export async function getSetting(db: Db, key: string): Promise<string | undefined> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value;
}

export async function setSetting(db: Db, key: string, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}

/** Has it been long enough since the last check? */
export async function bankCheckDue(db: Db, now = new Date()): Promise<boolean> {
  const last = Date.parse((await getSetting(db, CHECKED_KEY)) ?? '');
  return Number.isNaN(last) || now.getTime() - last >= BANK_CHECK_EVERY_MS || now.getTime() < last;
}

function backOff(cursor: string): string {
  const t = Date.parse(cursor);
  return Number.isNaN(t) || cursor === EPOCH ? EPOCH : new Date(Math.max(0, t - OVERLAP_MS)).toISOString();
}

/**
 * Download everything that changed since last time.
 * Returns how many local rows changed (0 = nothing new, no need to reload).
 * If the server doesn't have the bank table yet, does nothing.
 */
export async function pullBank(db: Db, remote: BankRemote, now = new Date()): Promise<number> {
  // New fields to keep: start over from the beginning, once. Saved first, so a dropped
  // connection resumes from the cursor instead of starting over again.
  if (Number((await getSetting(db, FIELDS_KEY)) ?? 0) < BANK_FIELDS) {
    await setSetting(db, CURSOR_KEY, EPOCH);
    await setSetting(db, FIELDS_KEY, String(BANK_FIELDS));
  }
  let cursor = (await getSetting(db, CURSOR_KEY)) ?? EPOCH;
  let since = backOff(cursor);
  let changed = 0;
  try {
    for (;;) {
      const rows = await remote.changedSince(since, PAGE);
      if (!rows.length) break;
      changed += await applyBankRows(db, rows);
      const last = rows[rows.length - 1].updated_at;
      if (last && last > cursor) cursor = last;
      // Save as we go so a dropped connection doesn't restart a big first download.
      await setSetting(db, CURSOR_KEY, cursor);
      if (rows.length < PAGE || !last || last === since) break;
      since = last;
    }
  } catch (e) {
    if (!(e instanceof MissingTableError)) throw e;
  }
  await setSetting(db, CHECKED_KEY, now.toISOString());
  return changed;
}

/** "relation does not exist" / "Could not find the table … in the schema cache". */
const missingTable = (m: string) => /relation .* does not exist|could not find the table/i.test(m);

export function supabaseBankRemote(sb: SupabaseClient): BankRemote {
  return {
    async changedSince(since, limit) {
      const { data, error } = await sb
        .from('recipe_bank')
        .select('id, recipe, status, variant_of, variant, updated_at')
        .gt('updated_at', since)
        .order('updated_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(limit);
      if (error && missingTable(error.message)) throw new MissingTableError(error.message);
      if (error) throw new Error(error.message);
      return (data ?? []) as BankRow[];
    },
  };
}

/**
 * Every recipe the app suggests from, without duplicates. Earlier lists win, so a
 * saved copy beats the bank, and the bank's copy of a built-in recipe beats the app's.
 */
export function combineRecipes(...lists: Recipe[][]): Recipe[] {
  const seen = new Set<string>();
  const out: Recipe[] = [];
  for (const list of lists) {
    for (const r of list) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
    }
  }
  return out;
}
