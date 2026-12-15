// Shapes the recipe bank generator asks Claude for, and the briefs it plans from.

import { z } from 'zod';

// snack is for simple dishes (recipe-bank-simple); the main plan's coverage gives it no share.
export const MEALS = ['breakfast', 'lunch', 'dinner', 'side', 'snack', 'dessert'] as const;
export type Meal = (typeof MEALS)[number];

/** Main protein families the coverage plan balances. */
export const PROTEINS = [
  'chicken',
  'beef',
  'pork',
  'turkey',
  'seafood',
  'egg',
  'tofu',
  'legume',
  'dairy',
  'vegetable',
  // Desserts and sweet bakes: no main protein to balance.
  'sweet',
] as const;
export type Protein = (typeof PROTEINS)[number];

/** Tags the app understands (src/domain/recipeTypes.ts). Generated tags must come from this list. */
export const TAGS = [
  'breakfast',
  'lunch',
  'dinner',
  'side',
  'quick',
  'high-protein',
  'vegetarian',
  'vegan',
  'healthy',
  'comfort',
  'soup',
  'stew',
  'salad',
  'pasta',
  'noodles',
  'bowl',
  'stir-fry',
  'sheet-pan',
  'sandwich',
  'wrap',
  'tacos',
  'burger',
  'seafood',
  'casserole',
  'one-pot',
  'make-ahead',
  'kid-friendly',
  'budget',
  // How it's made (src/domain/recipeTypes.ts reads these for the No-cook, No-bake and Microwave collections).
  // validate.ts checks them against the steps and drops any that aren't true.
  'no-cook',
  'no-bake',
  'microwave',
  // Desserts and baking (src/domain/recipeTypes.ts: the Dessert meal and the baking chips).
  // validate.ts drops "baking" when nothing goes in the oven.
  'dessert',
  'baking',
] as const;

/** One planned dish, as Claude proposes it (the id is made from the title in code). */
export const PlannedDishSchema = z.object({
  title: z.string().describe('the dish name as a home cook would say it'),
  meal: z.enum(MEALS),
  protein: z.enum(PROTEINS).describe('the main protein family ("sweet" for desserts and sweet bakes)'),
  cuisine: z.string().describe('lowercase, e.g. "mexican", "american", "thai"'),
  minutes: z.number().int().describe('realistic total minutes for the main recipe'),
  idea: z.string().describe('one sentence: what makes this version good, key ingredients'),
});
export type PlannedDish = z.infer<typeof PlannedDishSchema>;

export const PlanRoundSchema = z.object({ dishes: z.array(PlannedDishSchema) });

/**
 * A simple dish (Simple meals: 2, 3 or 4 ingredients). Planned by hand in
 * recipe-bank-simple/plan.json; prompts.ts and validate.ts hold the writer to it.
 */
export interface SimpleSpec {
  /**
   * Exactly the ingredients that count, as on a shopping list ("frozen puff pastry", "brie").
   * Salt, black pepper, cooking oil and water are free and never listed (src/domain/simpleMeals.ts).
   */
  ingredients: string[];
  /** A brand to suggest for an ingredient, by its name above: { "garlic and herb cheese spread": "Boursin" }. */
  brands?: Record<string, string>;
  /** The one optional garnish the writer may add, if any. Nothing else optional is allowed. */
  optional?: string;
}

/** A planned dish with its bank id. `fromDraft`: the AI-request draft it replaces (see fromAi.ts). */
export type Brief = PlannedDish & { slug: string; fromDraft?: string; simple?: SimpleSpec };

const IngredientSchema = z.object({
  name: z
    .string()
    .describe('singular, lowercase, no quantities or prep words, as it would appear on a shopping list, e.g. "chicken thigh", "onion"'),
  use: z.enum(['all', 'half', 'some']).describe('how much of one typical package or unit this uses'),
  optional: z.boolean(),
  amount: z.string().describe('how much for the stated servings, in US kitchen units, e.g. "1½ lb", "1 medium", "2 tbsp"'),
  contains: z
    .array(z.string())
    .describe(
      'allergens a packaged or prepared ingredient has that its name does not show, in plain words: "wheat flour", "milk", "egg", "soy", "sesame", "peanut", a tree nut by name ("pine nut", "cashew"), "fish", "shrimp". Empty for whole foods and when the name already shows it.',
    ),
});

export const GeneratedRecipeSchema = z.object({
  title: z.string(),
  minutes: z.number().int().describe('total minutes, start to plate, including oven and simmer time'),
  activeMinutes: z.number().int().describe('hands-on minutes (chopping, stirring), at most minutes'),
  kind: z.enum(['assembly', 'recipe']).describe('assembly = no real cooking skill needed (sandwich, salad bowl)'),
  cuisine: z.string(),
  tags: z.array(z.enum(TAGS)),
  servings: z.number().int(),
  mainProtein: z.string().describe('the main protein ingredient name exactly as in ingredients, or "" if none'),
  ingredients: z.array(IngredientSchema),
  steps: z.array(z.string()).describe('short, practical steps; each one names the ingredients it uses'),
  nutrition: z
    .object({
      kcal: z.number().int(),
      protein: z.number().int().describe('grams'),
      carbs: z.number().int().describe('grams'),
      fat: z.number().int().describe('grams'),
    })
    .describe('per serving, worked out from the ingredient amounts'),
});
export type GeneratedRecipe = z.infer<typeof GeneratedRecipeSchema>;

export const GeneratedSetSchema = z.object({
  recipe: GeneratedRecipeSchema,
  quick: GeneratedRecipeSchema.nullable().describe('the 20-minute version, or null if the recipe already takes 20 minutes or less'),
  highProtein: GeneratedRecipeSchema.nullable().describe(
    'the high-protein version, or null if the recipe is already high in protein (35 g+ per serving) or a high-protein version would not make sense',
  ),
});
export type GeneratedSet = z.infer<typeof GeneratedSetSchema>;
