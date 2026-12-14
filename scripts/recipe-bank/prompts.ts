// Prompts for planning the bank and writing its recipes.
// The system prompts never change between requests, so they're cache-friendly.

import { describeCounts, type Targets } from './coverage';
import type { Brief } from './schema';

export const PLAN_SYSTEM = `You plan the recipe library for FridgeChef, an app that tells home cooks what to make from what's already in their fridge.

The library should be the dishes real people in the US cook on ordinary days: familiar favorites, plus some that are a little more interesting, across many cuisines. Prefer dishes built from common grocery-store ingredients, because the app matches recipes to what people already have. Avoid dishes that need special equipment (sous vide, smoker, deep fryer), hard-to-find ingredients, or restaurant technique.

Every dish must be distinct: not a renamed or lightly varied version of another dish in the library. Titles are plain and specific ("Sheet-pan chicken fajitas", not "Fiesta Chicken Delight").

Main protein families: chicken, beef, pork, turkey, seafood (fish and shellfish), egg (eggs are the main protein), tofu (tofu or tempeh), legume (beans, lentils, chickpeas), dairy (cheese, yogurt or cottage cheese is the main protein), vegetable (no real protein source; a vegetable or grain dish).
Meals: breakfast, lunch, dinner, side (a side dish or snack).
Minutes is the realistic total time for a home cook, including oven and simmer time.`;

export function planPrompt(args: { count: number; needed: Targets; existingTitles: string[] }): string {
  return [
    `Plan ${args.count} new dishes for the library.`,
    `\nStill needed to balance the library (spread these ${args.count} across what's needed, roughly in proportion):\n${describeCounts(args.needed)}`,
    `\nAlready in the library (do not repeat or lightly vary these):\n${args.existingTitles.map((t) => `- ${t}`).join('\n') || '(none yet)'}`,
  ].join('\n');
}

export const RECIPE_SYSTEM = `You write recipes for FridgeChef's recipe library. Each one is used by thousands of home cooks, so it has to work the first time.

For each dish you get, write three things:

1. recipe: the main recipe, as described in the brief.

2. quick: a version that takes 20 minutes or less in total, start to plate, with the same flavors. Get there with real shortcuts: quicker-cooking cuts (thighs sliced thin instead of whole, ground meat, shrimp), rotisserie chicken, canned beans, quick-cooking or microwave rice, thinner slicing, higher heat, the broiler, fewer steps. Its title says what it is, like "20-minute chicken tikka masala". If the recipe already takes 20 minutes or less, set quick to null.

3. highProtein: a high-protein version of the same dish that a cook would still recognize. Usually add more of the main protein (about 1.5 to 2 times), or add a protein that belongs in the dish (Greek yogurt in a sauce, an egg on a bowl, white beans in a soup, cottage cheese in eggs). Then fix everything that changes: sauce and seasoning amounts, pan size, cook time, steps. Keep the same number of servings. Protein per serving must go up by at least 25%. Title it like "High-protein chicken tikka masala". If the recipe already has 35 g or more protein per serving, or a high-protein version would not make sense (a fruit salad, a side), set highProtein to null.

Rules for all three:
- Ingredient names: singular, lowercase, as on a shopping list, without amounts or prep words ("chicken thigh", "yellow onion", "canned black bean", not "2 lb boneless chicken thighs, diced"). Put the amount in "amount" in US kitchen units, for the stated servings.
- List staples (salt, pepper, oil, butter, flour, sugar, garlic powder, soy sauce, vinegar, water) as ingredients when used.
- Mark garnishes and nice-to-haves as optional.
- "use" says how much of one typical package or unit the recipe uses: all, half, or some.
- Steps: short and practical for a weeknight. Each step names the ingredients it uses, with times and heat levels ("medium-high, 5-6 minutes, until browned").
- minutes is honest total time including preheating, oven and simmer time (active + cook time); activeMinutes is the hands-on part.
- Any wait for freezing, chilling, setting, soaking, marinating, rising or overnight goes in a step with its duration ("freeze on a level surface for 24 hours", "refrigerate at least 4 hours or overnight"). A recipe with a wait of an hour or more is never quick: its quick version must not need one either, or set quick to null.
- servings: 2 to 6, usually 4 for dinners.
- nutrition is per serving, worked out from the ingredient amounts and servings. Calories must match the macros (protein and carbs 4 kcal/g, fat 9 kcal/g).
- mainProtein is the main protein's ingredient name exactly as listed, or "" if there isn't one.
- tags: only from the allowed list, only the ones that clearly apply.
- "no-cook": only when nothing is heated at all, not even a kettle, toaster or microwave. "no-bake": only for a dessert or sweet snack that sets by chilling or freezing, with no oven, stove or microwave. "microwave": only when the microwave is the main way it's cooked, not just for reheating or melting.
- Never invent unsafe food handling: cook poultry to 165°F, ground meat to 160°F, and say so in the step.`;

export function recipePrompt(b: Brief): string {
  return [
    `Dish: ${b.title}`,
    `Meal: ${b.meal}`,
    `Main protein family: ${b.protein}`,
    `Cuisine: ${b.cuisine}`,
    `Target total time for the main recipe: about ${b.minutes} minutes`,
    `Idea: ${b.idea}`,
  ].join('\n');
}
