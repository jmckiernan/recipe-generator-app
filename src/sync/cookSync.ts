// Sync "who's cooking" assignments with the household. Two lanes, one per table:
// - dinners: public.meal_plan_cooks (migration 0011_meal_plan_cooks.sql), one row a
//   night, as before breakfast and lunch had cooks, so older versions of the app keep
//   working with it;
// - breakfasts and lunches: public.meal_plan_daytime_cooks (0015_meal_plan_daytime_cooks.sql),
//   one row a day and meal.
// Each lane uploads its own assignments and pulls from its own cursor.
//
// The household database may not have a table yet (the owner runs the migrations by
// hand). Then the first request fails with PGRST205 / 42P01 / 404 and that lane turns
// itself off for the rest of the session: one debug line, no error shown, and the
// assignments keep working on this device. They upload once the table exists.
//
// No Supabase or SQLite imports beyond types, so it's tested with fakes.

import type { SupabaseClient } from '@supabase/supabase-js';
import { applyRemote, isMissingTable, markClean, toWire, type CookAssignment, type CookMap, type CookWireRow } from '../domain/mealCooks';
import type { DayMeal } from '../domain/recipeTypes';
import { EPOCH } from './engine';

export class CookTableMissing extends Error {}

export interface CookRemote {
  upsert(rows: CookWireRow[]): Promise<void>;
  /** Rows changed after `since`, oldest first. */
  changedSince(householdId: string, since: string, limit: number): Promise<CookWireRow[]>;
}

export interface CookStoreState {
  map: CookMap;
  /** Newest meal_plan_cooks (dinners) updated_at pulled so far. */
  cursor: string;
  /** Newest meal_plan_daytime_cooks (breakfasts and lunches) updated_at pulled so far. */
  daytimeCursor?: string;
  householdId?: string;
}

/** Which table a sync round works with: dinners (0011) or breakfasts and lunches (0015). */
export type CookLane = 'dinner' | 'daytime';

const LANES: Record<CookLane, { table: string; onConflict: string; migration: string; what: string }> = {
  dinner: { table: 'meal_plan_cooks', onConflict: 'household_id,plan_date', migration: '0011_meal_plan_cooks.sql', what: 'cook assignments' },
  daytime: {
    table: 'meal_plan_daytime_cooks',
    onConflict: 'household_id,plan_date,meal',
    migration: '0015_meal_plan_daytime_cooks.sql',
    what: 'breakfast and lunch cooks',
  },
};

/** The table a lane syncs with (for live updates). */
export const cookTable = (lane: CookLane): string => LANES[lane].table;

/** Is this assignment carried by the lane? */
const inLane = (a: CookAssignment, lane: CookLane) => ((a.meal ?? 'dinner') === 'dinner') === (lane === 'dinner');

const cursorOf = (s: CookStoreState, lane: CookLane) => (lane === 'dinner' ? s.cursor : (s.daytimeCursor ?? EPOCH));
const withCursor = (s: CookStoreState, lane: CookLane, cursor: string): CookStoreState =>
  lane === 'dinner' ? { ...s, cursor } : { ...s, daytimeCursor: cursor };

export interface CookStore {
  load(): Promise<CookStoreState>;
  save(state: CookStoreState): Promise<void>;
}

const PAGE = 500;
const OVERLAP_MS = 5_000;

function backOff(cursor: string): string {
  const t = Date.parse(cursor);
  return Number.isNaN(t) || cursor === EPOCH ? EPOCH : new Date(Math.max(0, t - OVERLAP_MS)).toISOString();
}

export interface CookSyncResult {
  pushed: number;
  changed: number;
  /** The lane's table doesn't exist yet (0011 or 0015 not run). */
  missing: boolean;
}

/** One round for one lane: upload its local changes, pull everyone else's. */
export async function syncCooks(
  store: CookStore,
  remote: CookRemote,
  householdId: string,
  myUserId: string | undefined,
  lane: CookLane = 'dinner',
): Promise<CookSyncResult> {
  let state = await store.load();
  // A different household (or the first sync): upload everything and read theirs from the start.
  if (state.householdId !== householdId) {
    const map: CookMap = {};
    for (const [k, a] of Object.entries(state.map)) map[k] = { ...a, dirty: true };
    state = { map, cursor: EPOCH, daytimeCursor: EPOCH, householdId };
    await store.save(state);
  }

  const pending = Object.values(state.map).filter((a) => a.dirty && inLane(a, lane));
  const rows: CookWireRow[] = [];
  const sent: { date: string; meal?: DayMeal; updatedAt: string }[] = [];
  for (const a of pending) {
    const w = toWire(a, householdId, myUserId);
    if (!w) continue;
    rows.push(w);
    sent.push({ date: a.date, meal: a.meal, updatedAt: a.updatedAt });
  }
  try {
    if (rows.length) await remote.upsert(rows);
    let cursor = cursorOf(state, lane);
    let since = backOff(cursor);
    const pulled: CookWireRow[] = [];
    for (;;) {
      const page = await remote.changedSince(householdId, since, PAGE);
      if (!page.length) break;
      pulled.push(...page);
      const last = page[page.length - 1].updated_at;
      if (last && last > cursor) cursor = last;
      if (page.length < PAGE || !last || last === since) break;
      since = last;
    }
    // Re-read: an assignment may have changed while we were on the network.
    const fresh = await store.load();
    const cleaned = markClean(fresh.map, sent);
    const merged = applyRemote(cleaned, pulled);
    if (rows.length || merged.changed || cursor !== cursorOf(fresh, lane)) {
      await store.save(withCursor({ ...fresh, map: merged.map, householdId }, lane, cursor));
    }
    return { pushed: rows.length, changed: merged.changed, missing: false };
  } catch (e) {
    if (e instanceof CookTableMissing) return { pushed: 0, changed: 0, missing: true };
    throw e;
  }
}

/**
 * Runs syncCooks for one lane, and after its table turns out to be missing stays off
 * for the rest of the session (until reset()). Other errors (offline) just retry next time.
 */
export function cookSyncRunner(
  log: (msg: string) => void = (m) => console.debug(m),
  /** Optional memory that outlives a page reload (the web's sessionStorage). */
  memo?: { get(): boolean; set(): void },
  lane: CookLane = 'dinner',
) {
  let disabled = memo?.get() ?? false;
  return {
    get disabled() {
      return disabled;
    },
    async run(store: CookStore, remote: CookRemote, householdId: string, myUserId: string | undefined): Promise<CookSyncResult | null> {
      if (disabled) return null;
      try {
        const r = await syncCooks(store, remote, householdId, myUserId, lane);
        if (r.missing) {
          disabled = true;
          memo?.set();
          const l = LANES[lane];
          log(`[cooks] ${l.table} table not found (run ${l.migration}); keeping ${l.what} on this device.`);
        }
        return r;
      } catch {
        return null; // offline or a hiccup: changes stay marked and upload next time
      }
    },
    reset() {
      disabled = false;
    },
  };
}

const MEMO_KEYS: Record<CookLane, string> = { dinner: 'fridgechef.cookSyncMissing', daytime: 'fridgechef.daytimeCookSyncMissing' };

/** Web: remember "table missing" for the browser tab's session, so reloads don't ask again. */
export function sessionMemo(lane: CookLane = 'dinner'): { get(): boolean; set(): void } | undefined {
  const MEMO_KEY = MEMO_KEYS[lane];
  try {
    const ss = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    if (!ss) return undefined;
    return {
      get: () => {
        try {
          return ss.getItem(MEMO_KEY) === '1';
        } catch {
          return false;
        }
      },
      set: () => {
        try {
          ss.setItem(MEMO_KEY, '1');
        } catch {
          // private mode: in-memory only
        }
      },
    };
  } catch {
    return undefined;
  }
}

export function supabaseCookRemote(sb: SupabaseClient, lane: CookLane = 'dinner'): CookRemote {
  const { table, onConflict } = LANES[lane];
  return {
    async upsert(rows) {
      // The server stamps updated_at / updated_by itself.
      const { error, status } = await sb.from(table).upsert(rows, { onConflict });
      if (error && isMissingTable({ ...error, status })) throw new CookTableMissing(error.message);
      if (error) throw new Error(error.message);
    },
    async changedSince(householdId, since, limit) {
      const { data, error, status } = await sb
        .from(table)
        .select('*')
        .eq('household_id', householdId)
        .gt('updated_at', since)
        .order('updated_at', { ascending: true })
        .limit(limit);
      if (error && isMissingTable({ ...error, status })) throw new CookTableMissing(error.message);
      if (error) throw new Error(error.message);
      return (data ?? []) as CookWireRow[];
    },
  };
}
