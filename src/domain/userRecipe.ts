// Recipes and ideas you add yourself: "Avocado toast with pickled onions" with
// three ingredients you remember, or a full recipe with steps. Only the name is required.

import type { Recipe, RecipeIngredient } from './types';
import { parseIngredientLine } from './ingredientLine';
import { slug } from './recipeImport';
import { waitAhead, waitPhrase } from './waitTime';

export interface RecipeDraft {
  title: string;
  /** One ingredient per line (or comma-separated), with or without amounts: "2 slices sourdough". */
  ingredients: string;
  /** One step per line. Leading "1." numbering is removed. */
  steps: string;
  /** Where you had it, or anything else to remember. */
  notes: string;
  minutes: string;
  servings: string;
}

export const EMPTY_DRAFT: RecipeDraft = { title: '', ingredients: '', steps: '', notes: '', minutes: '', servings: '' };

const UNICODE_FRACTIONS = '½⅓⅔¼¾⅛';
/** Leading amount on a line: "2", "1 1/2 cups", "½ cup", "3 slices of". */
const AMOUNT = new RegExp(
  `^((\\d+\\s+)?\\d+/\\d+|\\d+(\\.\\d+)?|[${UNICODE_FRACTIONS}]|\\d+\\s*[${UNICODE_FRACTIONS}])(\\s*(-|to)\\s*\\d+)?` +
    '(\\s*(cups?|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|ounces?|oz|pounds?|lbs?|grams?|g|kg|ml|pinch(es)?|dash(es)?|handfuls?|' +
    'splash(es)?|cans?|jars?|slices?|cloves?|sticks?|pieces?|bunch(es)?|heads?|small|medium|large)\\b\\.?)?',
  'i',
);

/** Foods with "and" in their name: one food, not two. */
const AND_FOODS =
  /\b(?:half and half|mac(?:aroni)? and cheese|sweet and sour|salt and vinegar|cookies and cream|pork and beans|bread and butter)\b/gi;

/** Split an ingredients box into lines: one per line, or comma-separated when it's all on one line. */
function ingredientLines(text: string): string[] {
  const lines = text
    .split(/\n/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
  // "bread, avocado, pickled onion" typed on one line means three ingredients;
  // "milk, half and half and eggs" means three too.
  if (lines.length === 1 && lines[0].includes(',')) {
    return lines[0]
      .replace(AND_FOODS, (food) => food.replace(/\s+and\s+/i, ' & '))
      .split(/,|\band\b/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  return lines;
}

export function parseUserIngredients(text: string): RecipeIngredient[] {
  const out: RecipeIngredient[] = [];
  for (const line of ingredientLines(text)) {
    const ing = parseIngredientLine(line);
    if (!ing || out.some((o) => o.name === ing.name)) continue;
    const amount = line.match(AMOUNT)?.[0].trim();
    out.push(amount ? { ...ing, amount } : ing);
  }
  return out;
}

export function parseSteps(text: string): string[] {
  return text
    .split(/\n/)
    .map((l) => l.replace(/^\s*(\d+[.)]|step\s*\d+[:.]?|[-•*])\s*/i, '').trim())
    .filter(Boolean);
}

const positive = (s: string, max: number): number | undefined => {
  const n = Math.round(Number(s.trim()));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : undefined;
};

/**
 * Build a recipe from the form. Keeps `existing`'s id (and its other details) when editing.
 * Unknown time is stored as 0 and shown as nothing rather than a made-up number.
 */
export function buildUserRecipe(d: RecipeDraft, existing?: Recipe, now: Date = new Date()): Recipe {
  const title = d.title.trim().replace(/\s+/g, ' ');
  const steps = parseSteps(d.steps);
  // Ingredients left as they were keep their details (how much of each gets used).
  const unchanged = !!existing && d.ingredients.trim() === draftFrom(existing).ingredients.trim();
  const ingredients = unchanged && existing ? existing.ingredients : parseUserIngredients(d.ingredients);
  // The bank's baby-friendly review was of the dish as written: change what's in it or
  // how it's made and only the app's own rules decide (domain/baby.ts).
  const sameDish = unchanged && !!existing && parseSteps(d.steps).join('\n') === existing.steps.join('\n');
  const notes = d.notes.trim();
  return {
    ...existing,
    id: existing?.id || `user-${slug(title) || 'recipe'}-${now.getTime().toString(36)}`,
    title,
    minutes: positive(d.minutes, 24 * 60) ?? 0,
    // A recipe with real steps; otherwise a quick idea you put together.
    kind: steps.length >= 2 ? 'recipe' : 'assembly',
    tags: existing?.tags ?? [],
    ingredients,
    steps,
    servings: positive(d.servings, 50) ?? existing?.servings ?? 2,
    source: existing?.source ?? 'user',
    notes: notes || undefined,
    baby: sameDish ? existing?.baby : undefined,
  };
}

/** The form, filled in from a recipe you're editing. */
export function draftFrom(r: Recipe): RecipeDraft {
  return {
    title: r.title,
    ingredients: r.ingredients.map((i) => (i.amount ? `${i.amount} ${i.name}` : i.name) + (i.optional ? ' (optional)' : '')).join('\n'),
    steps: r.steps.join('\n'),
    notes: r.notes ?? '',
    minutes: r.minutes > 0 ? String(r.minutes) : '',
    servings: r.servings ? String(r.servings) : '',
  };
}

/** An idea you saved without a recipe yet: no steps. */
export function isIdea(r: Recipe): boolean {
  return r.steps.length === 0;
}

/**
 * "25 min", or nothing when the time isn't known. A long wait the minutes leave
 * out is added: "10 min + freeze 24 h", "10 min + chill overnight".
 */
export function minutesLabel(r: Pick<Recipe, 'minutes'> & { steps?: string[] }): string {
  const time = r.minutes > 0 ? `${r.minutes} min` : '';
  const w = r.steps ? waitAhead({ minutes: r.minutes, steps: r.steps }) : null;
  if (!w) return time;
  return time ? `${time} + ${waitPhrase(w)}` : waitPhrase(w);
}
