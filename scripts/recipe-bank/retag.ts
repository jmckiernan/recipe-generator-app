// Tag checks on the published bank.
//
//   npm run bank -- retag --dry-run [--json out.json]
//     Read-only check against the "long waits are never quick" rule: every row whose
//     'quick' tag would come off, and every 'quick' version that still needs a long
//     wait (so should be unpublished).
//
//   npm run bank -- retag --desserts [--dry-run]
//     Sweets the app counts as desserts get the tags the build now gives them
//     (validate.ts sweetTags): 'dessert', 'baking' when baked, never 'side'.
//     --dry-run lists the changes; without it the rows are updated in place and stay
//     published, and phones pick the new tags up on their next check. Only with the
//     owner's go-ahead: it writes to the production bank.
//
// Reads with SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).

import { waitAhead, waitPhrase, readyMinutes, type WaitKind } from '../../src/domain/waitTime';
import type { Recipe } from '../../src/domain/types';
import { PAGE, type BankTable } from './supabase';
import { sweetTags } from './validate';

export interface BankRow {
  id: string;
  variant_of: string | null;
  variant: 'quick' | 'high-protein' | null;
  tags: string[] | null;
  minutes: number | null;
  recipe: Recipe;
  /** When the row last changed (read by readPublished). */
  updated_at?: string;
}

export interface RetagLine {
  id: string;
  title: string;
  minutes: number;
  wait: string;
}

export interface RetagReport {
  rows: number;
  /** Rows tagged 'quick' now, and after the new rule. */
  quickTagBefore: number;
  quickTagAfter: number;
  /** Rows the app counts as quick ("Weeknight in 20": 20 minutes or less), by stated minutes and by ready time. */
  under20Before: number;
  under20After: number;
  /** Rows with a long wait the minutes leave out, by kind. */
  waitsByKind: Partial<Record<WaitKind, number>>;
  /** 'quick' tag would be removed. */
  dropQuickTag: RetagLine[];
  /** 'quick' versions that still need a long wait: unpublish. */
  unpublishQuick: RetagLine[];
}

const line = (r: BankRow, wait: string): RetagLine => ({ id: r.id, title: r.recipe.title, minutes: r.recipe.minutes, wait });

export function retagReport(rows: BankRow[]): RetagReport {
  const out: RetagReport = {
    rows: rows.length,
    quickTagBefore: 0,
    quickTagAfter: 0,
    under20Before: 0,
    under20After: 0,
    waitsByKind: {},
    dropQuickTag: [],
    unpublishQuick: [],
  };
  for (const row of rows) {
    const r = row.recipe;
    const tags = row.tags ?? r.tags ?? [];
    const quick = tags.includes('quick') || r.tags?.includes('quick');
    const w = waitAhead(r);
    if (quick) out.quickTagBefore += 1;
    if (quick && !w) out.quickTagAfter += 1;
    if (r.minutes > 0 && r.minutes <= 20) out.under20Before += 1;
    if (r.minutes > 0 && readyMinutes(r) <= 20) out.under20After += 1;
    if (!w) continue;
    out.waitsByKind[w.kind] = (out.waitsByKind[w.kind] ?? 0) + 1;
    if (quick) out.dropQuickTag.push(line(row, waitPhrase(w)));
    if (row.variant === 'quick') out.unpublishQuick.push(line(row, waitPhrase(w)));
  }
  return out;
}

export function formatReport(rep: RetagReport): string {
  const list = (xs: RetagLine[]) => (xs.length ? xs.map((x) => `- ${x.id} | ${x.title} | ${x.minutes} min + ${x.wait}`).join('\n') : '- none');
  const kinds = Object.entries(rep.waitsByKind)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
  return [
    `Published rows: ${rep.rows}`,
    `Tagged quick: ${rep.quickTagBefore} now, ${rep.quickTagAfter} under the new rule (${rep.dropQuickTag.length} lose the tag)`,
    `20 minutes or less (Weeknight in 20): ${rep.under20Before} by stated minutes, ${rep.under20After} counting waits`,
    `Long waits not counted in minutes: ${Object.values(rep.waitsByKind).reduce((a, b) => a + (b ?? 0), 0)} (${kinds || 'none'})`,
    '',
    `'quick' tag would be removed (${rep.dropQuickTag.length}):`,
    list(rep.dropQuickTag),
    '',
    `'quick' versions that still need a long wait, to unpublish (${rep.unpublishQuick.length}):`,
    list(rep.unpublishQuick),
    '',
    'Dry run: nothing was changed.',
  ].join('\n');
}

export interface SweetRetag {
  id: string;
  title: string;
  before: string[];
  after: string[];
  /** The row's recipe with the new tags, ready to write back. */
  entry: { id: string; variant_of: string | null; variant: 'quick' | 'high-protein' | null; recipe: Recipe };
}

/** Published sweets whose tags don't say so yet, with the tags they'd get. Rows already right are left out. */
export function sweetRetags(rows: BankRow[]): SweetRetag[] {
  const out: SweetRetag[] = [];
  for (const row of rows) {
    const before = row.recipe.tags ?? row.tags ?? [];
    const recipe = { ...row.recipe, tags: before };
    const after = sweetTags(recipe);
    if (after.length === before.length && after.every((t) => before.includes(t))) continue;
    out.push({
      id: row.id,
      title: recipe.title,
      before,
      after,
      entry: { id: row.id, variant_of: row.variant_of, variant: row.variant, recipe: { ...recipe, tags: after } },
    });
  }
  return out;
}

export function formatSweetRetags(list: SweetRetag[], dryRun: boolean): string {
  const count = (pred: (x: SweetRetag) => boolean) => list.filter(pred).length;
  const diff = (x: SweetRetag) =>
    [...x.after.filter((t) => !x.before.includes(t)).map((t) => `+${t}`), ...x.before.filter((t) => !x.after.includes(t)).map((t) => `-${t}`)].join(' ');
  return [
    `Sweets to retag: ${list.length}`,
    `  +dessert ${count((x) => !x.before.includes('dessert'))}, +baking ${count((x) => !x.before.includes('baking') && x.after.includes('baking'))}, -side ${count((x) => x.before.includes('side'))}`,
    '',
    ...list.map((x) => `- ${x.id} | ${x.title} | ${diff(x)}`),
    '',
    dryRun ? 'Dry run: nothing was changed. Run without --dry-run to update these rows.' : '',
  ].join('\n');
}

/** Write the new tags. The rows stay published; the table's trigger bumps updated_at so phones fetch them. */
export async function applySweetRetags(table: Pick<BankTable, 'updateRecipe'>, list: SweetRetag[]): Promise<number> {
  for (const x of list) await table.updateRecipe(x.entry);
  return list.length;
}

/** Every published row, PAGE at a time, over the REST API. Reads only. */
export async function readPublished(fetcher: typeof fetch = fetch): Promise<BankRow[]> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SECRET_KEY (Supabase → Project Settings → API Keys).');
  const out: BankRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const q = `select=id,variant_of,variant,tags,minutes,recipe,updated_at&status=eq.published&order=id&offset=${offset}&limit=${PAGE}`;
    const res = await fetcher(`${url.replace(/\/$/, '')}/rest/v1/recipe_bank?${q}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error(`Reading recipe_bank failed: ${res.status} ${await res.text()}`);
    const rows = (await res.json()) as BankRow[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
