// Sync "who's cooking" assignments with the household (public.meal_plan_cooks,
// migration 0011_meal_plan_cooks.sql).
//
// The household database may not have the table yet (the owner runs 0011 by hand).
// Then the first request fails with PGRST205 / 42P01 / 404 and sync turns itself
// off for the rest of the session: one debug line, no error shown, and the
// assignments keep working on this device. They upload once the table exists.
//
// No Supabase or SQLite imports beyond types, so it's tested with fakes.

import type { SupabaseClient } from '@supabase/supabase-js';
import { applyRemote, isMissingTable, markClean, toWire, type CookMap, type CookWireRow } from '../domain/mealCooks';
import { EPOCH } from './engine';

export class CookTableMissing extends Error {}

export interface CookRemote {
  upsert(rows: CookWireRow[]): Promise<void>;
  /** Rows changed after `since`, oldest first. */
  changedSince(householdId: string, since: string, limit: number): Promise<CookWireRow[]>;
}

export interface CookStoreState {
  map: CookMap;
  cursor: string;
  householdId?: string;
}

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
  /** The table doesn't exist yet (0011 not run). */
  missing: boolean;
}

/** One round: upload local changes, pull everyone else's. */
export async function syncCooks(store: CookStore, remote: CookRemote, householdId: string, myUserId: string | undefined): Promise<CookSyncResult> {
  let state = await store.load();
  // A different household (or the first sync): upload everything and read theirs from the start.
  if (state.householdId !== householdId) {
    const map: CookMap = {};
    for (const [d, a] of Object.entries(state.map)) map[d] = { ...a, dirty: true };
    state = { map, cursor: EPOCH, householdId };
    await store.save(state);
  }

  const pending = Object.values(state.map).filter((a) => a.dirty);
  const rows: CookWireRow[] = [];
  const sent: { date: string; updatedAt: string }[] = [];
  for (const a of pending) {
    const w = toWire(a, householdId, myUserId);
    if (!w) continue;
    rows.push(w);
    sent.push({ date: a.date, updatedAt: a.updatedAt });
  }
  try {
    if (rows.length) await remote.upsert(rows);
    let cursor = state.cursor;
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
    if (rows.length || merged.changed || cursor !== fresh.cursor) {
      await store.save({ map: merged.map, cursor, householdId });
    }
    return { pushed: rows.length, changed: merged.changed, missing: false };
  } catch (e) {
    if (e instanceof CookTableMissing) return { pushed: 0, changed: 0, missing: true };
    throw e;
  }
}

/**
 * Runs syncCooks, and after the table turns out to be missing stays off for the
 * rest of the session (until reset()). Other errors (offline) just retry next time.
 */
export function cookSyncRunner(
  log: (msg: string) => void = (m) => console.debug(m),
  /** Optional memory that outlives a page reload (the web's sessionStorage). */
  memo?: { get(): boolean; set(): void },
) {
  let disabled = memo?.get() ?? false;
  return {
    get disabled() {
      return disabled;
    },
    async run(store: CookStore, remote: CookRemote, householdId: string, myUserId: string | undefined): Promise<CookSyncResult | null> {
      if (disabled) return null;
      try {
        const r = await syncCooks(store, remote, householdId, myUserId);
        if (r.missing) {
          disabled = true;
          memo?.set();
          log('[cooks] meal_plan_cooks table not found (run 0011_meal_plan_cooks.sql); keeping cook assignments on this device.');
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

const MEMO_KEY = 'fridgechef.cookSyncMissing';

/** Web: remember "table missing" for the browser tab's session, so reloads don't ask again. */
export function sessionMemo(): { get(): boolean; set(): void } | undefined {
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

export function supabaseCookRemote(sb: SupabaseClient): CookRemote {
  return {
    async upsert(rows) {
      // The server stamps updated_at / updated_by itself.
      const { error, status } = await sb.from('meal_plan_cooks').upsert(rows, { onConflict: 'household_id,plan_date' });
      if (error && isMissingTable({ ...error, status })) throw new CookTableMissing(error.message);
      if (error) throw new Error(error.message);
    },
    async changedSince(householdId, since, limit) {
      const { data, error, status } = await sb
        .from('meal_plan_cooks')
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
