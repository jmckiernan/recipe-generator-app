// Quick add: turn typed text ("2 onions, milk, cream cheese best by Jan 4") into
// food in My Food. Used by the My Food add box and the first-run setup. Reading the
// text is src/domain/foodText.ts; this saves what it finds.

import type { SQLiteDatabase } from 'expo-sqlite';
import { readFoodText } from '../domain/foodText';
import type { Location } from '../domain/types';
import * as repo from '../db/repo';

/** Adds the foods in `text`; `where` overrides each food's usual place. Returns their names. */
export async function addFoodText(db: SQLiteDatabase, text: string, where?: Location): Promise<string[]> {
  const foods = readFoodText(text, { location: where });
  for (const f of foods) await repo.addItem(db, f);
  return foods.map((f) => f.name);
}
