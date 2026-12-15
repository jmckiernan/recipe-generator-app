// Collections you make yourself: a name, an icon, an optional note, and the
// recipes you put in it (any recipe: the bank, built-in, saved, AI or your own).
// Kept in SQLite on this device. The built-in collections are rules over the
// recipes (domain/collections), so there's nothing of theirs to store or change.

import type { Db } from '../sync/localStore';
import { cleanCollectionFields, type UserCollection } from '../domain/userCollections';
import { inTransaction } from './transaction';
import { UUID_SQL } from './schema';

interface CollectionRow {
  id: string;
  name: string;
  icon: string;
  note: string;
  created_at: string;
}

/** Your collections, oldest first, each with its recipes newest-added first. */
export async function listUserCollections(db: Db): Promise<UserCollection[]> {
  const rows = await db.getAllAsync<CollectionRow>('SELECT id, name, icon, note, created_at FROM user_collections ORDER BY created_at, name');
  const members = await db.getAllAsync<{ collection_id: string; recipe_id: string }>(
    'SELECT collection_id, recipe_id FROM user_collection_recipes ORDER BY added_at DESC, rowid DESC',
  );
  const byCollection = new Map<string, string[]>();
  for (const m of members) byCollection.set(m.collection_id, [...(byCollection.get(m.collection_id) ?? []), m.recipe_id]);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    icon: r.icon,
    note: r.note,
    createdAt: r.created_at,
    recipeIds: byCollection.get(r.id) ?? [],
  }));
}

/** Make a collection, optionally with recipes already in it. Returns its id. */
export async function createUserCollection(
  db: Db,
  fields: { name: string; icon?: string; note?: string },
  recipeIds: string[] = [],
): Promise<string> {
  const { name, icon, note } = cleanCollectionFields(fields);
  if (!name) throw new Error('A collection needs a name');
  const row = await db.getFirstAsync<{ id: string }>(`SELECT ${UUID_SQL} AS id`);
  const id = row!.id;
  const now = new Date().toISOString();
  await inTransaction(db, async (tx) => {
    await tx.runAsync(
      'INSERT INTO user_collections (id, name, icon, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      name,
      icon,
      note,
      now,
      now,
    );
    for (const recipeId of recipeIds) {
      await tx.runAsync(
        'INSERT OR IGNORE INTO user_collection_recipes (collection_id, recipe_id, added_at) VALUES (?, ?, ?)',
        id,
        recipeId,
        now,
      );
    }
  });
  return id;
}

/** Rename a collection, or change its icon or note. */
export async function updateUserCollection(db: Db, id: string, fields: { name: string; icon?: string; note?: string }): Promise<void> {
  const { name, icon, note } = cleanCollectionFields(fields);
  if (!name) throw new Error('A collection needs a name');
  await db.runAsync(
    'UPDATE user_collections SET name = ?, icon = ?, note = ?, updated_at = ? WHERE id = ?',
    name,
    icon,
    note,
    new Date().toISOString(),
    id,
  );
}

/** Delete a collection. The recipes in it stay where they are. */
export async function deleteUserCollection(db: Db, id: string): Promise<void> {
  await inTransaction(db, async (tx) => {
    await tx.runAsync('DELETE FROM user_collection_recipes WHERE collection_id = ?', id);
    await tx.runAsync('DELETE FROM user_collections WHERE id = ?', id);
  });
}

/** Put a recipe in a collection (it goes first), or take it out. */
export async function setInCollection(db: Db, collectionId: string, recipeId: string, on: boolean): Promise<void> {
  if (on) {
    await db.runAsync(
      `INSERT OR IGNORE INTO user_collection_recipes (collection_id, recipe_id, added_at)
       SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM user_collections WHERE id = ?)`,
      collectionId,
      recipeId,
      new Date().toISOString(),
      collectionId,
    );
  } else {
    await db.runAsync('DELETE FROM user_collection_recipes WHERE collection_id = ? AND recipe_id = ?', collectionId, recipeId);
  }
}

/** A recipe you deleted leaves your collections too. */
export async function removeFromAllCollections(db: Db, recipeId: string): Promise<void> {
  await db.runAsync('DELETE FROM user_collection_recipes WHERE recipe_id = ?', recipeId);
}
