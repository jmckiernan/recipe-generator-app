// People without an account (usually kids) that the household cooks for.
// Kept in SQLite on this device and, in a household, synced like shared food.

import type { Db } from '../sync/localStore';
import { isPortionSize, type Person } from '../domain/household';
import { UUID_SQL } from './schema';

interface PersonRow {
  id: string;
  name: string;
  allergies: string;
  dislikes: string;
  portion: string;
  mild: number;
}

const list = (json: string): string[] => {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export function toPerson(r: PersonRow): Person {
  return {
    id: r.id,
    name: r.name,
    allergies: list(r.allergies),
    dislikes: list(r.dislikes),
    portion: isPortionSize(r.portion) ? r.portion : 'adult',
    mild: r.mild === 1,
  };
}

export async function listPeople(db: Db): Promise<Person[]> {
  const rows = await db.getAllAsync<PersonRow>('SELECT * FROM household_people WHERE deleted = 0 ORDER BY created_at, name');
  return rows.map(toPerson);
}

/** Add someone (no id) or change them. Returns their id. */
export async function savePerson(db: Db, p: Omit<Person, 'id'> & { id?: string }): Promise<string> {
  const now = new Date().toISOString();
  const vals = [p.name.trim().slice(0, 40), JSON.stringify(p.allergies), JSON.stringify(p.dislikes), p.portion, p.mild ? 1 : 0, now];
  if (p.id) {
    await db.runAsync(
      `UPDATE household_people SET name = ?, allergies = ?, dislikes = ?, portion = ?, mild = ?, updated_at = ?, dirty = 1, deleted = 0 WHERE id = ?`,
      ...vals,
      p.id,
    );
    return p.id;
  }
  const row = await db.getFirstAsync<{ id: string }>(`SELECT ${UUID_SQL} AS id`);
  const id = row!.id;
  await db.runAsync(
    `INSERT INTO household_people (name, allergies, dislikes, portion, mild, updated_at, id, created_at, dirty, deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
    ...vals,
    id,
    now,
  );
  return id;
}

/** Soft delete, so the removal reaches the other phones too. */
export async function removePerson(db: Db, id: string): Promise<void> {
  await db.runAsync('UPDATE household_people SET deleted = 1, dirty = 1, updated_at = ? WHERE id = ?', new Date().toISOString(), id);
}
