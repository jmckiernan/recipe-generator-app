// Who's cooking each planned meal, kept on this device (settings table, as JSON)
// so the feature works without Supabase. In a household, src/sync/cookSync.ts
// uploads changes and pulls everyone else's.

import type { Db } from '../sync/localStore';
import { EPOCH } from '../sync/engine';
import { pruneOld, type CookMap } from '../domain/mealCooks';
import { toISODate } from '../domain/shelfLife';

const KEY = 'meal_cooks';

export interface CookState {
  map: CookMap;
  /** Newest server updated_at pulled so far: dinners (meal_plan_cooks). */
  cursor: string;
  /** The same for breakfasts and lunches (meal_plan_daytime_cooks). */
  daytimeCursor?: string;
  /** The household the cursor belongs to; a different one starts the sync over. */
  householdId?: string;
}

export async function loadCooks(db: Db): Promise<CookState> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', KEY);
  if (!row) return { map: {}, cursor: EPOCH };
  try {
    const v = JSON.parse(row.value) as Partial<CookState>;
    return {
      map: v.map && typeof v.map === 'object' ? v.map : {},
      cursor: typeof v.cursor === 'string' ? v.cursor : EPOCH,
      daytimeCursor: typeof v.daytimeCursor === 'string' ? v.daytimeCursor : EPOCH,
      householdId: typeof v.householdId === 'string' ? v.householdId : undefined,
    };
  } catch {
    return { map: {}, cursor: EPOCH };
  }
}

/** Called after assignments change here or arrive from the household. */
export const cookListeners = new Set<() => void>();

export async function saveCooks(db: Db, state: CookState): Promise<void> {
  const tidy: CookState = { ...state, map: pruneOld(state.map, toISODate(new Date())) };
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    KEY,
    JSON.stringify(tidy),
  );
  cookListeners.forEach((f) => f());
}

/** Read, change and save in one go. */
export async function updateCooks(db: Db, change: (map: CookMap) => CookMap): Promise<CookMap> {
  const s = await loadCooks(db);
  const map = change(s.map);
  if (map !== s.map) await saveCooks(db, { ...s, map });
  return map;
}
