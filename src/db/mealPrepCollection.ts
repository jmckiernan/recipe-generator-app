// Your changes to the Meal prep collection (domain/mealPrepCollection): recipes you
// added, and the app's picks you took out. The rest of it is a rule over the recipes,
// so there's nothing else to store. Kept in SQLite on this device.

import type { Db } from '../sync/localStore';
import type { MealPrepChoice } from '../domain/mealPrepCollection';

/** Your changes, newest first. */
export async function listMealPrepChoices(db: Db): Promise<MealPrepChoice[]> {
  const rows = await db.getAllAsync<{ recipe_id: string; included: number }>(
    'SELECT recipe_id, included FROM meal_prep_recipes ORDER BY changed_at DESC, rowid DESC',
  );
  return rows.map((r) => ({ recipeId: r.recipe_id, in: r.included === 1 }));
}

/**
 * Store a change (domain mealPrepChange says which): 'in' adds the recipe, 'out' takes one
 * of the app's picks out, 'forget' goes back to what the app picks.
 */
export async function setMealPrepChoice(db: Db, recipeId: string, change: 'in' | 'out' | 'forget'): Promise<void> {
  if (change === 'forget') {
    await db.runAsync('DELETE FROM meal_prep_recipes WHERE recipe_id = ?', recipeId);
    return;
  }
  await db.runAsync(
    `INSERT INTO meal_prep_recipes (recipe_id, included, changed_at) VALUES (?, ?, ?)
     ON CONFLICT(recipe_id) DO UPDATE SET included = excluded.included, changed_at = excluded.changed_at`,
    recipeId,
    change === 'in' ? 1 : 0,
    new Date().toISOString(),
  );
}
