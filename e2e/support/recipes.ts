// The recipes a fresh app can show (built-in library, store meals, drinks and the fake
// recipe bank), for checks that need to know which titles an allergy must hide.

import type { Page } from '@playwright/test';
import { BUILTIN_RECIPES } from '../../src/data/recipes';
import { BUILTIN_DRINKS } from '../../src/data/drinks';
import { STORE_MEALS } from '../../src/data/storeMeals';
import { violatesAllergies } from '../../src/domain/taste';
import type { Recipe } from '../../src/domain/types';
import { BANK_SEED } from '../fixtures/bank';

export const KNOWN_RECIPES: Recipe[] = [
  ...BUILTIN_RECIPES,
  ...STORE_MEALS,
  ...BUILTIN_DRINKS,
  ...BANK_SEED.filter((b) => b.status !== 'retired' && Array.isArray(b.recipe.ingredients)).map((b) => b.recipe as unknown as Recipe),
];

/**
 * Titles of every known recipe that breaks one of these allergies, leaving out a title that
 * a safe recipe also has (two "Ground beef tacos", one with cheese), which can't be told apart.
 */
export function forbiddenTitles(allergies: string[]): Set<string> {
  const safe = allowedTitles(allergies);
  return new Set(KNOWN_RECIPES.filter((r) => violatesAllergies(r, allergies) && !safe.has(r.title)).map((r) => r.title));
}

/** Titles of every known recipe that is fine with these allergies. */
export function allowedTitles(allergies: string[]): Set<string> {
  return new Set(KNOWN_RECIPES.filter((r) => !violatesAllergies(r, allergies)).map((r) => r.title));
}

/** Each line of text on the page, trimmed (titles are their own lines). */
export async function pageLines(page: Page): Promise<string[]> {
  const text = await page.evaluate(() => document.body.innerText);
  return text.split('\n').map((l) => l.trim()).filter(Boolean);
}

/** The lines on the page that are a title these allergies forbid. */
export async function forbiddenShown(page: Page, allergies: string[]): Promise<string[]> {
  const bad = forbiddenTitles(allergies);
  return (await pageLines(page)).filter((l) => bad.has(l));
}

/** The lines on the page that are known recipe titles (any). */
export async function titlesShown(page: Page): Promise<string[]> {
  const all = new Set(KNOWN_RECIPES.map((r) => r.title));
  return (await pageLines(page)).filter((l) => all.has(l));
}
