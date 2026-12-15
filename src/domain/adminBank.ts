// Admin → Recipe bank: wording, search patterns and the editor's form, kept free of
// Supabase and React so they can be tested. The database checks every save again
// (recipe_bank_prepare in 0007, the admin functions in 0017).

export type BankStatus = 'draft' | 'published' | 'retired';
export type BankOrigin = 'generated' | 'ai-request' | 'builtin' | 'editor';
export type BankVariant = 'quick' | 'high-protein';

/** One row in the list. */
export interface BankListRow {
  id: string;
  title: string;
  status: BankStatus;
  origin: BankOrigin;
  variant_of: string | null;
  variant: BankVariant | null;
  kind: string;
  cuisine: string | null;
  minutes: number;
  servings: number;
  kcal: number | null;
  protein_g: number | null;
  main_protein: string | null;
  updated_at: string;
  created_at: string;
}

/** One row with its recipe, for the recipe page. */
export interface BankRow extends BankListRow {
  recipe: Record<string, unknown>;
  tags: string[];
}

/** A short line for a related recipe (its versions, or its main recipe). */
export interface BankLink {
  id: string;
  title: string;
  status: BankStatus;
  variant: BankVariant | null;
}

/** admin_bank_summary() */
export interface BankSummary {
  published: number;
  published_versions: number;
  draft: number;
  draft_ai_request: number;
  retired: number;
  last_change_at: string | null;
  newest_draft_at: string | null;
}

export const STATUS_LABEL: Record<BankStatus, string> = { draft: 'Draft', published: 'Published', retired: 'Retired' };

export const ORIGIN_LABEL: Record<BankOrigin, string> = {
  generated: 'Written by the bank tool',
  'ai-request': "From someone's AI request",
  builtin: 'Built into the app',
  editor: 'Added by hand',
};

export const VARIANT_LABEL: Record<BankVariant, string> = { quick: 'Quick version', 'high-protein': 'High-protein version' };

/**
 * A title search as an ilike pattern: the words in order, anything between them.
 * %, _ and \ are escaped so they match themselves.
 */
export function titlePattern(query: string): string {
  const words = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[\\%_]/g, (c) => `\\${c}`));
  return words.length ? `%${words.join('%')}%` : '%';
}

/** A query that could be (part of) a row id, so the search tries ids too. */
export const looksLikeId = (query: string) => /^[a-z0-9][a-z0-9-]*$/i.test(query.trim()) && query.trim().length >= 2;

/** "25 min · 4 servings · Mexican · 520 kcal · 32 g protein" */
export function bankMeta(r: Pick<BankListRow, 'minutes' | 'servings' | 'cuisine' | 'kcal' | 'protein_g' | 'kind'>): string {
  return [
    `${r.minutes} min`,
    `${r.servings} serving${r.servings === 1 ? '' : 's'}`,
    r.kind === 'assembly' ? 'no-cook' : '',
    r.cuisine ? r.cuisine.charAt(0).toUpperCase() + r.cuisine.slice(1) : '',
    r.kcal != null ? `${r.kcal} kcal` : '',
    r.protein_g != null ? `${r.protein_g} g protein` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What a status change will do, for the confirm box. */
export function statusChangeText(row: Pick<BankListRow, 'status' | 'variant_of'>, to: 'published' | 'retired', versions: BankLink[]): string {
  if (to === 'retired') {
    const live = versions.filter((v) => v.status !== 'retired').length;
    const also = live ? ` Its ${live === 1 ? 'version is' : `${live} versions are`} retired with it.` : '';
    return `Phones drop it at their next check (within about 6 hours). Plans and favorites that use it keep their own copy.${also}`;
  }
  if (row.status === 'draft') {
    const drafts = versions.filter((v) => v.status === 'draft').length;
    const also = drafts ? ` Its ${drafts === 1 ? 'draft version is' : `${drafts} draft versions are`} published with it.` : '';
    return `Phones download it at their next check (within about 6 hours).${also}`;
  }
  const retired = !row.variant_of && versions.some((v) => v.status === 'retired');
  return `Phones download it again at their next check.${retired ? ' Its versions stay retired: bring each back on its own page.' : ''}`;
}

// ---------- The editor ----------

export type Use = 'all' | 'half' | 'some';

/** One ingredient line in the form. `rest` keeps the fields the form doesn't show. */
export interface IngredientForm {
  name: string;
  amount: string;
  use: Use;
  optional: boolean;
  rest: Record<string, unknown>;
}

export interface BankForm {
  title: string;
  minutes: string;
  activeMinutes: string;
  servings: string;
  cuisine: string;
  mainProtein: string;
  /** Comma-separated. */
  tags: string;
  why: string;
  ingredients: IngredientForm[];
  /** One step a line. */
  steps: string;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const isUse = (v: unknown): v is Use => v === 'all' || v === 'half' || v === 'some';

/** The form for a recipe as stored. */
export function formFromRecipe(recipe: Record<string, unknown>): BankForm {
  const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
  const steps = Array.isArray(recipe.steps) ? recipe.steps : [];
  return {
    title: str(recipe.title),
    minutes: num(recipe.minutes),
    activeMinutes: num(recipe.activeMinutes),
    servings: num(recipe.servings),
    cuisine: str(recipe.cuisine),
    mainProtein: str(recipe.mainProtein),
    tags: Array.isArray(recipe.tags) ? recipe.tags.filter((t) => typeof t === 'string').join(', ') : '',
    why: str(recipe.why),
    ingredients: ingredients.map((raw) => {
      const i = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      const { name, amount, use, optional, ...rest } = i;
      return { name: str(name), amount: str(amount), use: isUse(use) ? use : 'all', optional: optional === true, rest };
    }),
    // A line break inside a step would split it in two; steps don't have them.
    steps: steps.map((s) => str(s).replace(/\s*\n\s*/g, ' ')).join('\n'),
  };
}

/** A whole number from a form field: undefined when blank, NaN when it isn't one. */
function whole(text: string): number | undefined {
  const t = text.trim();
  if (!t) return undefined;
  return /^\d+$/.test(t) ? Number(t) : NaN;
}

/** Set a text field, or drop it when blank. */
function setText(out: Record<string, unknown>, key: string, value: string) {
  const v = value.trim();
  if (v) out[key] = v;
  else delete out[key];
}

/**
 * The recipe to save: the stored one with the form's fields put in. Fields the form
 * doesn't show (nutrition, store, add-ons, the baby review…) stay as they were.
 */
export function recipeFromForm(base: Record<string, unknown>, f: BankForm): { recipe: Record<string, unknown> } | { error: string } {
  const title = f.title.trim();
  if (!title) return { error: 'Give it a title.' };
  const minutes = whole(f.minutes);
  if (minutes === undefined || Number.isNaN(minutes) || minutes < 1 || minutes > 1440) return { error: 'Minutes must be a whole number from 1 to 1440.' };
  const active = whole(f.activeMinutes);
  if (Number.isNaN(active) || (active !== undefined && active > minutes)) return { error: 'Hands-on minutes must be a whole number, no more than the total.' };
  const servings = whole(f.servings);
  if (Number.isNaN(servings) || servings === 0 || (servings !== undefined && servings > 50)) return { error: 'Servings must be a whole number from 1 to 50.' };

  const ingredients = f.ingredients
    .map((i) => ({ ...i, name: i.name.trim(), amount: i.amount.trim() }))
    .filter((i) => i.name || i.amount);
  if (ingredients.some((i) => !i.name)) return { error: 'Every ingredient needs a name (clear the amount too to remove a line).' };
  if (ingredients.length === 0) return { error: 'A recipe needs at least one ingredient.' };
  const steps = f.steps
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (steps.length === 0) return { error: 'A recipe needs at least one step.' };

  const out: Record<string, unknown> = { ...base, title, minutes };
  if (active === undefined) delete out.activeMinutes;
  else out.activeMinutes = active;
  if (servings === undefined) delete out.servings;
  else out.servings = servings;
  setText(out, 'cuisine', f.cuisine);
  setText(out, 'mainProtein', f.mainProtein);
  setText(out, 'why', f.why);
  out.tags = [
    ...new Set(
      f.tags
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  out.ingredients = ingredients.map((i) => {
    const line: Record<string, unknown> = { ...i.rest, name: i.name, use: i.use };
    if (i.optional) line.optional = true;
    else delete line.optional;
    if (i.amount) line.amount = i.amount;
    return line;
  });
  out.steps = steps;
  return { recipe: out };
}

/** The raw JSON box: an object, or why it isn't one. */
export function parseRecipeJson(text: string): { recipe: Record<string, unknown> } | { error: string } {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    return { error: `That isn't valid JSON: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { error: 'The recipe must be a JSON object ({ … }).' };
  return { recipe: v as Record<string, unknown> };
}

/** Same recipe? (Key order doesn't matter.) */
export function sameRecipe(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Would saving this drop the baby-friendly review? (The database drops it when ingredients or steps change.) */
export function dropsBabyReview(before: Record<string, unknown>, after: Record<string, unknown>): boolean {
  return 'baby' in after && (!sameRecipe(before.ingredients, after.ingredients) || !sameRecipe(before.steps, after.steps));
}

/** The result line after a save. */
export function editResultText(r: { changed: string[]; baby_review_dropped: boolean }): string {
  if (r.changed.length === 0) return 'Nothing changed.';
  const baby = r.baby_review_dropped ? ' The baby-friendly review was dropped: the app’s own rules decide until the bank tool reviews it again.' : '';
  return `Saved (${r.changed.join(', ')}).${baby}`;
}
