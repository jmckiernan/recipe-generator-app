// Household state + background sync for the app.
// Sync runs: shortly after any local change, when another member changes
// something (Supabase Realtime), and whenever the app comes to the foreground.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getSupabase, supabaseConfigured } from './supabase';
import * as api from './householdApi';
import { syncOnce, type Table } from './engine';
import { prepareForHousehold, sqliteLocalStore } from './localStore';
import type { Member } from '../domain/household';
import type { Profile } from '../domain/types';
import { syncTables, tableFor, type ShareKey } from '../domain/sharing';
import { sameData } from '../lib/keepUnchanged';
import { t } from '../i18n';

export type SyncState = 'off' | 'syncing' | 'ok' | 'error';

export interface HouseholdSync {
  configured: boolean;
  session: Session | null;
  email: string | undefined;
  myUserId: string | undefined;
  household: api.Household | null;
  members: Member[];
  sync: { state: SyncState; lastSyncedAt?: Date; error?: string; missing?: Table[] };
  scheduleSync: () => void;
  syncNow: () => Promise<void>;
  /**
   * Call after turning sharing for a category on or off (the profile is saved
   * separately). Turning one on adds what's on this phone to the household.
   */
  sharingChanged: (key: ShareKey, on: boolean) => Promise<void>;
  sendCode: (email: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  createHousehold: (name: string, displayName: string) => Promise<void>;
  joinHousehold: (code: string, displayName: string) => Promise<void>;
  leaveHousehold: () => Promise<void>;
  signOut: () => Promise<void>;
}

export function useHouseholdSync(
  db: SQLiteDatabase,
  profile: Profile | null,
  /** Re-read local data after a pull changed something. */
  reload: () => Promise<void>,
): HouseholdSync {
  const sb = getSupabase();
  const [session, setSession] = useState<Session | null>(null);
  const [household, setHousehold] = useState<api.Household | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [sync, setSync] = useState<HouseholdSync['sync']>({ state: 'off' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const again = useRef(false);
  const householdRef = useRef<api.Household | null>(null);
  householdRef.current = household;
  // What you share; read at sync time so a change applies to the next sync.
  const tablesRef = useRef<Table[]>(syncTables(profile?.share));
  tablesRef.current = syncTables(profile?.share);
  const userId = session?.user.id;

  const local = useMemo(() => sqliteLocalStore(db), [db]);

  const syncNow = useCallback(async () => {
    const h = householdRef.current;
    if (!sb || !h) return;
    if (running.current) {
      again.current = true; // a change arrived mid-sync; go once more after
      return;
    }
    running.current = true;
    let missing: Table[] = [];
    setSync((s) => ({ ...s, state: 'syncing' }));
    try {
      do {
        again.current = false;
        const r = await syncOnce(local, api.supabaseRemote(sb), h.id, tablesRef.current);
        missing = r.missing;
        if (r.changed > 0) await reload();
      } while (again.current);
      setSync({ state: 'ok', lastSyncedAt: new Date(), missing });
    } catch (e) {
      // Changes stay on the phone and upload on the next try.
      setSync((s) => ({ ...s, state: 'error', error: e instanceof Error ? e.message : String(e) }));
    } finally {
      running.current = false;
    }
  }, [sb, local, reload]);

  const scheduleSync = useCallback(() => {
    if (!householdRef.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      syncNow();
    }, 800);
  }, [syncNow]);

  const refreshMembers = useCallback(async () => {
    const h = householdRef.current;
    if (!sb || !h) return;
    const fresh = await api.listMembers(sb, h.id);
    // Same members as before: keep the old list, so suggestions aren't worked out again.
    setMembers((prev) => (sameData(prev, fresh) ? prev : fresh));
  }, [sb]);

  // Auth session
  useEffect(() => {
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  // Which household am I in?
  useEffect(() => {
    if (!sb || !userId) {
      setHousehold(null);
      setMembers([]);
      setSync({ state: 'off' });
      return;
    }
    let cancelled = false;
    api
      .myHousehold(sb, userId)
      .then((h) => {
        if (!cancelled) setHousehold(h);
      })
      .catch((e) => setSync({ state: 'error', error: String(e) }));
    return () => {
      cancelled = true;
    };
  }, [sb, userId]);

  // In a household: load members, sync, listen for changes.
  useEffect(() => {
    if (!sb || !household) return;
    refreshMembers().catch(() => {});
    syncNow();
    const filter = `household_id=eq.${household.id}`;
    const channel = sb
      .channel(`household-${household.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter }, () => scheduleSync())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shopping', filter }, () => scheduleSync())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recipes', filter }, () => scheduleSync())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'waste_log', filter }, () => scheduleSync())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookmarks', filter }, () => scheduleSync())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_members', filter }, () => {
        refreshMembers().catch(() => {});
      })
      .subscribe();
    // People without an account (kids), on a channel of their own: until the household
    // database has the table (0010), this one fails without taking the others down.
    const peopleChannel = sb
      .channel(`household-people-${household.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_people', filter }, () => scheduleSync())
      .subscribe();
    const appState = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        syncNow();
        refreshMembers().catch(() => {});
      }
    });
    return () => {
      sb.removeChannel(channel);
      sb.removeChannel(peopleChannel);
      appState.remove();
    };
  }, [sb, household, syncNow, scheduleSync, refreshMembers]);

  // Share my name and allergies with the household when they change.
  const myRow = members.find((m) => m.userId === userId);
  const myName = profile?.displayName ?? '';
  const myAllergies = profile?.allergies ?? [];
  const allergyKey = myAllergies.join('|');
  useEffect(() => {
    if (!sb || !household || !myRow) return;
    if (myRow.displayName === myName && myRow.allergies.join('|') === allergyKey) return;
    api
      .updateMe(sb, myName, allergyKey ? allergyKey.split('|') : [])
      .then(refreshMembers)
      .catch(() => {});
  }, [sb, household, myRow, myName, allergyKey, refreshMembers]);

  // Share my dislikes, portion and spice preference too (needs 0010; skipped quietly before then).
  const myDislikes = (profile?.dislikes ?? []).join('|');
  const myPortion = profile?.portion ?? 'adult';
  const myMild = !!profile?.mild;
  const prefsMissing = useRef(false);
  useEffect(() => {
    if (!sb || !household || !myRow || prefsMissing.current) return;
    if ((myRow.dislikes ?? []).join('|') === myDislikes && (myRow.portion ?? 'adult') === myPortion && !!myRow.mild === myMild) return;
    api
      .updateMyPrefs(sb, { dislikes: myDislikes ? myDislikes.split('|') : [], portion: myPortion, mild: myMild })
      .then((ok) => {
        if (!ok) prefsMissing.current = true;
        else return refreshMembers();
      })
      .catch(() => {});
  }, [sb, household, myRow, myDislikes, myPortion, myMild, refreshMembers]);

  const startHousehold = useCallback(
    async (h: api.Household) => {
      await prepareForHousehold(db); // your food merges into the household
      householdRef.current = h;
      setHousehold(h);
    },
    [db],
  );

  // One object for as long as nothing in it changes: every screen gets it through
  // the app's data, and a new one each render would redo their work.
  return useMemo<HouseholdSync>(() => {
    const need = () => {
      if (!sb) throw new Error(t('account.errors.householdNotSetUp'));
      return sb;
    };
    return {
      configured: supabaseConfigured(),
      session,
      email: session?.user.email,
      myUserId: userId,
      household,
      members,
      sync,
      scheduleSync,
      syncNow,
      sharingChanged: async (key, on) => {
        // Start sharing: upload everything on this phone and read the household's from the start.
        if (on) await prepareForHousehold(db, [tableFor(key)]);
        scheduleSync();
      },
      sendCode: (email) => api.sendCode(need(), email),
      signInWithGoogle: () => api.signInWithGoogle(need()),
      verifyCode: (email, code) => api.verifyCode(need(), email, code),
      createHousehold: async (name, displayName) => startHousehold(await api.createHousehold(need(), name, displayName)),
      joinHousehold: async (code, displayName) => startHousehold(await api.joinHousehold(need(), code, displayName)),
      leaveHousehold: async () => {
        await api.leaveHousehold(need());
        householdRef.current = null;
        setHousehold(null);
        setMembers([]);
        setSync({ state: 'off' });
        await prepareForHousehold(db); // keep a local copy; reset sync positions
      },
      signOut: async () => {
        await need().auth.signOut();
        householdRef.current = null;
        setHousehold(null);
      },
    };
  }, [sb, db, session, userId, household, members, sync, scheduleSync, syncNow, startHousehold]);
}
