// The household's members as last seen, kept on this device (settings table, as JSON).
// Their allergies are absolute, so they count from the first screen: before the
// household's list arrives at start, and with no connection at all.

import type { Db } from '../sync/localStore';
import type { Member } from '../domain/household';

const KEY = 'household_members';

export interface SavedMembers {
  householdId: string;
  members: Member[];
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);

/** The members last seen, or null when this device isn't in a household. */
export async function loadSavedMembers(db: Db): Promise<SavedMembers | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', KEY);
  if (!row) return null;
  try {
    const v = JSON.parse(row.value) as { householdId?: unknown; members?: unknown };
    if (typeof v.householdId !== 'string' || !Array.isArray(v.members)) return null;
    const members = (v.members as Partial<Member>[])
      .filter((m) => m && typeof m.userId === 'string')
      .map((m): Member => ({
        userId: m.userId as string,
        displayName: typeof m.displayName === 'string' ? m.displayName : '',
        allergies: strings(m.allergies),
        dislikes: strings(m.dislikes),
        portion: m.portion,
        mild: m.mild === true,
      }));
    return { householdId: v.householdId, members };
  } catch {
    return null;
  }
}

/** Keep the members just read from the household; null once this device is in none. */
export async function saveMembers(db: Db, saved: SavedMembers | null): Promise<void> {
  if (!saved) {
    await db.runAsync('DELETE FROM settings WHERE key = ?', KEY);
    return;
  }
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    KEY,
    JSON.stringify(saved),
  );
}
