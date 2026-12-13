// Save recipes the AI writes for people into the shared recipe bank, as drafts.
// Drafts never reach phones: an editor upgrades or publishes them later (see
// scripts/recipe-bank, `npm run bank -- import-ai`). Over time the most-asked-for
// dishes join the bank and need no AI call at all.
//
// Only the recipe itself is saved: never the person's request, food, or the
// "why this fits you" line. Off unless the project's secret key is set on the
// server as SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY); it must never be in the app.

export interface AiRecipe {
  title: string;
  minutes: number;
  kind: 'assembly' | 'recipe';
  cuisine: string;
  tags: string[];
  ingredients: { name: string; use: 'all' | 'half' | 'some'; optional: boolean; amount?: string }[];
  steps: string[];
  servings: number;
}

export interface BankDraft {
  id: string;
  recipe: Record<string, unknown>;
  status: 'draft';
  origin: 'ai-request';
}

/** "Sheet-pan Chicken Fajitas!" → "ai-sheet-pan-chicken-fajitas". One draft per dish title. */
export function draftId(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
    .replace(/-+$/, '');
  return slug.length >= 2 ? `ai-${slug}` : '';
}

/** The bank row for one AI recipe, or null if it isn't fit to keep. */
export function toDraft(r: AiRecipe): BankDraft | null {
  const id = draftId(r.title);
  const ingredients = r.ingredients
    .map((i) => ({
      name: i.name.trim().toLowerCase(),
      use: i.use,
      optional: !!i.optional,
      ...(i.amount?.trim() ? { amount: i.amount.trim() } : {}),
    }))
    .filter((i) => i.name);
  const steps = r.steps.map((s) => s.trim()).filter(Boolean);
  if (!id || ingredients.length === 0 || steps.length === 0 || !(r.minutes > 0)) return null;
  return {
    id,
    status: 'draft',
    origin: 'ai-request',
    recipe: {
      title: r.title.trim(),
      kind: r.kind,
      minutes: Math.max(1, Math.round(r.minutes)),
      servings: r.servings > 0 ? Math.round(r.servings) : 2,
      ...(r.cuisine.trim() ? { cuisine: r.cuisine.trim() } : {}),
      tags: r.tags.filter((t) => typeof t === 'string' && t.trim()),
      ingredients,
      steps,
    },
  };
}

type Env = Record<string, string | undefined>;

/**
 * Add the recipes as drafts. A dish already in the bank (same title) is left
 * alone. Never throws and gives up after a few seconds: saving is a bonus, the
 * person's answer must not wait on it or fail because of it.
 * @returns how many rows were sent (0 when switched off or on error)
 */
export async function saveToBank(recipes: AiRecipe[], env: Env = process.env, doFetch: typeof fetch = fetch): Promise<number> {
  const url = env.SUPABASE_URL?.replace(/\/$/, '');
  // The same key main uses for daily limits; the older name still works.
  const key = env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return 0;
  const rows = new Map<string, BankDraft>();
  for (const r of recipes) {
    const d = toDraft(r);
    if (d && !rows.has(d.id)) rows.set(d.id, d);
  }
  if (rows.size === 0) return 0;
  try {
    const res = await doFetch(`${url}/rest/v1/recipe_bank?on_conflict=id`, {
      method: 'POST',
      // The key goes only in `apikey`: that works for the legacy service_role key
      // and for the newer sb_secret_ keys (which Supabase rejects as a Bearer token).
      headers: {
        apikey: key,
        'content-type': 'application/json',
        prefer: 'resolution=ignore-duplicates,return=minimal',
      },
      body: JSON.stringify([...rows.values()]),
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) {
      console.error(`recipe bank: saving AI recipes failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
      return 0;
    }
    return rows.size;
  } catch (err) {
    console.error('recipe bank: saving AI recipes failed:', err instanceof Error ? err.message : err);
    return 0;
  }
}
