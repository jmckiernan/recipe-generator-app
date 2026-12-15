// Hand corrections to written recipes, kept in recipe-bank/edits.json (committed).
//
// A person (or a reviewer) reads review.md and finds something a cook would trip on: a step
// that says "2-3 minutes" where it takes 6, four steaks in one skillet, ¼ cup of batter per
// muffin where it should be ⅓. Rather than pay to write the dish again, write the fix down:
//
//   { "slug": "steak-au-poivre", "base": "<the `at` of the result it corrects>",
//     "why": "four steaks don't fit one skillet",
//     "changes": [
//       { "version": "recipe", "step": 3, "text": "Sear in two batches, ..." },
//       { "version": "recipe", "replace": "about ¼ cup each", "with": "about ⅓ cup each" },
//       { "version": "recipe", "ingredient": "water", "amount": "1½ cups plus 2 tbsp" },
//       { "version": "recipe", "fields": { "minutes": 35, "activeMinutes": 25 } },
//       { "version": "recipe", "removeStep": 5 },
//       { "version": "quick", "drop": true } ] }
//
// Steps are numbered as they stand when the change applies, so remove or insert steps last.
//
// `build` applies them on top of the written result, then runs the usual checks, so a fix can't
// sneak past them. `base` ties the fix to the result it was made against: when a dish is written
// again, its old fixes no longer apply and the report says so. A fix that doesn't apply (a step
// that isn't there, text that isn't found exactly once) rejects the dish rather than publish the
// version the fix was for.

import { z } from 'zod';
import { GeneratedRecipeSchema, type GeneratedRecipe, type GeneratedSet } from './schema';

const Version = z.enum(['recipe', 'quick', 'highProtein']);

const IngredientChange = z.object({
  version: Version,
  ingredient: z.string(),
  amount: z.string().optional(),
  name: z.string().optional(),
  use: GeneratedRecipeSchema.shape.ingredients.element.shape.use.optional(),
  optional: z.boolean().optional(),
  remove: z.literal(true).optional(),
});

const Change = z.union([
  z.object({ version: Version, step: z.number().int().min(1), text: z.string().min(1) }).strict(),
  z.object({ version: Version, insertStep: z.number().int().min(1), text: z.string().min(1) }).strict(),
  z.object({ version: Version, removeStep: z.number().int().min(1) }).strict(),
  z.object({ version: Version, replace: z.string().min(1), with: z.string() }).strict(),
  IngredientChange.strict(),
  z.object({ version: Version, add: GeneratedRecipeSchema.shape.ingredients.element, after: z.string().optional() }).strict(),
  z
    .object({
      version: Version,
      fields: GeneratedRecipeSchema.pick({ title: true, minutes: true, activeMinutes: true, servings: true, nutrition: true }).partial(),
    })
    .strict(),
  z.object({ version: z.enum(['quick', 'highProtein']), drop: z.literal(true) }).strict(),
]);
export type RecipeChange = z.infer<typeof Change>;

export const DishEditSchema = z.object({
  slug: z.string(),
  base: z.string(),
  why: z.string(),
  changes: z.array(Change).min(1),
});
export type DishEdit = z.infer<typeof DishEditSchema>;

export const EditsFileSchema = z.array(DishEditSchema);

/** Apply one dish's changes to a copy of its written set. Throws, saying which change, when one can't apply. */
export function applyChanges(set: GeneratedSet, changes: RecipeChange[]): GeneratedSet {
  const out = structuredClone(set);
  changes.forEach((c, n) => {
    const where = `change ${n + 1} (${c.version})`;
    if ('drop' in c) {
      out[c.version] = null;
      return;
    }
    const r: GeneratedRecipe | null = out[c.version];
    if (!r) throw new Error(`${where}: there is no ${c.version} version`);
    if ('step' in c) {
      if (c.step > r.steps.length) throw new Error(`${where}: step ${c.step} doesn't exist (${r.steps.length} steps)`);
      r.steps[c.step - 1] = c.text;
    } else if ('insertStep' in c) {
      if (c.insertStep > r.steps.length + 1) throw new Error(`${where}: can't insert at step ${c.insertStep} (${r.steps.length} steps)`);
      r.steps.splice(c.insertStep - 1, 0, c.text);
    } else if ('removeStep' in c) {
      if (c.removeStep > r.steps.length) throw new Error(`${where}: step ${c.removeStep} doesn't exist (${r.steps.length} steps)`);
      r.steps.splice(c.removeStep - 1, 1);
    } else if ('replace' in c) {
      const count = r.steps.reduce((n, s) => n + s.split(c.replace).length - 1, 0);
      if (count !== 1) throw new Error(`${where}: "${c.replace}" is in the steps ${count} times, not once`);
      const i = r.steps.findIndex((s) => s.includes(c.replace));
      // A function, so a "$" in the new text is taken literally.
      r.steps[i] = r.steps[i].replace(c.replace, () => c.with);
    } else if ('ingredient' in c) {
      const i = r.ingredients.findIndex((x) => x.name === c.ingredient);
      if (i < 0) throw new Error(`${where}: no ingredient named "${c.ingredient}"`);
      if (c.remove) {
        r.ingredients.splice(i, 1);
        return;
      }
      const ing = r.ingredients[i];
      if (c.amount !== undefined) ing.amount = c.amount;
      if (c.optional !== undefined) ing.optional = c.optional;
      if (c.use !== undefined) ing.use = c.use;
      if (c.name !== undefined) {
        if (r.mainProtein === ing.name) r.mainProtein = c.name;
        ing.name = c.name;
      }
    } else if ('add' in c) {
      if (r.ingredients.some((x) => x.name === c.add.name)) throw new Error(`${where}: "${c.add.name}" is already an ingredient`);
      const after = c.after === undefined ? r.ingredients.length - 1 : r.ingredients.findIndex((x) => x.name === c.after);
      if (after < 0) throw new Error(`${where}: no ingredient named "${c.after}" to add after`);
      r.ingredients.splice(after + 1, 0, c.add);
    } else {
      Object.assign(r, c.fields);
    }
  });
  return out;
}

/** The edits for each dish, by slug (a dish may have several entries; they apply in order). */
export function editsBySlug(edits: DishEdit[]): Map<string, DishEdit[]> {
  const m = new Map<string, DishEdit[]>();
  for (const e of edits) m.set(e.slug, [...(m.get(e.slug) ?? []), e]);
  return m;
}
