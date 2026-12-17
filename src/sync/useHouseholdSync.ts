// Household state + background sync for the app.
// Sync runs: shortly after any local change, when another member changes
// something (Supabase Realtime), whenever the app comes to the foreground, and
// when the connection is back after a failed sync.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getSupabase, supabaseConfigured } from './supabase';
import * as api from './householdApi';
import { syncOnce, type Table } from './engine';
import { prepareForHousehold, sqliteLocalStore } from './localStore';
import { saveMembers } from '../db/householdMembers';
import type { Member } from '../domain/household';
import type { Profile } from '../domain/types';
import { syncTables, tablesFor, type ShareKey } from '../domain/sharing';
import { sameData } from '../lib/keepUnchanged';
import { t } from '../i18n';

export type SyncState = 'off' | 'syncing' | 'ok' | 'error';

export interface HouseholdSync {
  configured: boolean;
  session: Session | null;
  email: string | undefined;
  myUserId: string | undefined;
  household: api.Household | null;
  /** Known whether this device is in a household: the server said so, or there are no accounts here. */
  householdKnown: boolean;
  members: Member[];
  /** members is the household's list as read since the app started (until then, see db/householdMembers). */
  membersReady: boolean;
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

/** After a failed sync or household lookup: try again after 5 s, 15 s, then every minute. */
const RETRY_WAITS = [5_000, 15_000, 60_000];
const retryWait = (attempt: number) => RETRY_WAITS[Math.min(attempt, RETRY_WAITS.length - 1)];

/** Calls back when the browser says the connection is back. Phones try again on a timer and when the app comes to the front. */
function onBackOnline(f: () => void): () => void {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
  window.addEventListener('online', f);
  return () => window.removeEventListener('online', f);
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
  const [householdKnown, setHouseholdKnown] = useState(!sb);
  const [members, setMembers] = useState<Member[]>([]);
  // The household the members list belongs to, once read.
  const [membersFor, setMembersFor] = useState<string | null>(null);
  const [sync, setSync] = useState<HouseholdSync['sync']>({ state: 'off' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const again = useRef(false);
  const retry = useRef<{ timer: ReturnType<typeof setTimeout> | null; attempt: number }>({ timer: null, attempt: 0 });
  const syncRef = useRef<() => Promise<void>>(async () => {});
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
    if (retry.current.timer) clearTimeout(retry.current.timer);
    retry.current.timer = null;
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
      retry.current.attempt = 0;
    } catch (e) {
      // Changes stay on the phone and upload on the next try, which doesn't wait for another change.
      setSync((s) => ({ ...s, state: 'error', error: e instanceof Error ? e.message : String(e) }));
      retry.current.timer = setTimeout(() => {
        retry.current.timer = null;
        void syncRef.current();
      }, retryWait(retry.current.attempt++));
    } finally {
      running.current = false;
    }
  }, [sb, local, reload]);
  syncRef.current = syncNow;
  useEffect(
    () => () => {
      if (retry.current.timer) clearTimeout(retry.current.timer);
    },
    [],
  );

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
    if (householdRef.current?.id !== h.id) return; // left meanwhile
    // Same members as before: keep the old list, so suggestions aren't worked out again.
    setMembers((prev) => (sameData(prev, fresh) ? prev : fresh));
    setMembersFor(h.id);
    // Kept on the phone: their allergies count at the next start before this list arrives, or offline.
    await saveMembers(db, { householdId: h.id, members: fresh });
  }, [sb, db]);

  // Auth session
  useEffect(() => {
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // Signed out, here or because the sign-in ended: in no household on this device now.
      // (No session at start can also mean no connection to renew it: that changes nothing.)
      if (event === 'SIGNED_OUT') {
        setHouseholdKnown(true);
        saveMembers(db, null).catch(() => {});
      }
    });
    return () => data.subscription.unsubscribe();
  }, [sb, db]);

  // Which household am I in? Asked again after a failure (no connection at start), waiting
  // longer each time, and as soon as the browser is back online.
  useEffect(() => {
    if (!sb || !userId) {
      setHousehold(null);
      setMembers([]);
      setMembersFor(null);
      setSync({ state: 'off' });
      return;
    }
    setHouseholdKnown(false);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    const ask = () => {
      timer = null;
      api.myHousehold(sb, userId).then(
        (h) => {
          if (cancelled) return;
          setHousehold(h);
          setHouseholdKnown(true);
          if (h) return;
          setMembers([]);
          setMembersFor(null);
          saveMembers(db, null).catch(() => {});
        },
        (e) => {
          if (cancelled) return;
          setSync({ state: 'error', error: String(e) });
          timer = setTimeout(ask, retryWait(attempt++));
        },
      );
    };
    ask();
    const stopOnline = onBackOnline(() => {
      if (!timer) return; // asked already, or asking now
      clearTimeout(timer);
      attempt = 0;
      ask();
    });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      stopOnline();
    };
  }, [sb, db, userId]);

  // In a household: load members, sync, listen for changes.
  useEffect(() => {
    if (!sb || !household) return;
    refreshMembers().catch(() => {});
    syncNow();
    // Back after a dropped connection: catch up both ways on what changed meanwhile.
    const catchUp = () => {
      syncNow();
      refreshMembers().catch(() => {});
    };
    let joined = false;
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
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') return;
        if (joined) catchUp(); // joined again after the connection dropped
        joined = true;
      });
    // People without an account (kids), on a channel of their own: until the household
    // database has the table (0010), this one fails without taking the others down.
    const peopleChannel = sb
      .channel(`household-people-${household.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_people', filter }, () => scheduleSync())
      .subscribe();
    // Prices you paid, on their own channel too, for a household database without them yet (0023).
    const pricesChannel = sb
      .channel(`household-prices-${household.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'prices', filter }, () => scheduleSync())
      .subscribe();
    // Meals out, likewise on their own channel (0024).
    const mealsOutChannel = sb
      .channel(`household-meals-out-${household.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meals_out', filter }, () => scheduleSync())
      .subscribe();
    const appState = AppState.addEventListener('change', (st) => {
      if (st === 'active') catchUp();
    });
    const stopOnline = onBackOnline(catchUp);
    return () => {
      sb.removeChannel(channel);
      sb.removeChannel(peopleChannel);
      sb.removeChannel(pricesChannel);
      sb.removeChannel(mealsOutChannel);
      appState.remove();
      stopOnline();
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
  // What we last sent and the server hasn't shown back yet. A household database
  // without the adult sizes (before 0021) stores them as "adult", so the row never
  // matches: send it once, not again on every refresh.
  const prefsSent = useRef('');
  useEffect(() => {
    if (!sb || !household || !myRow || prefsMissing.current) return;
    if ((myRow.dislikes ?? []).join('|') === myDislikes && (myRow.portion ?? 'adult') === myPortion && !!myRow.mild === myMild) {
      prefsSent.current = '';
      return;
    }
    const sending = `${household.id}\n${myDislikes}\n${myPortion}\n${myMild}`;
    if (prefsSent.current === sending) return;
    prefsSent.current = sending;
    api
      .updateMyPrefs(sb, { dislikes: myDislikes ? myDislikes.split('|') : [], portion: myPortion, mild: myMild })
      .then((ok) => {
        if (!ok) prefsMissing.current = true;
        else return refreshMembers();
      })
      .catch(() => {
        prefsSent.current = ''; // offline: try again next time
      });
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
      householdKnown,
      members,
      membersReady: household !== null && membersFor === household.id,
      sync,
      scheduleSync,
      syncNow,
      sharingChanged: async (key, on) => {
        // Start sharing: upload everything on this phone and read the household's from the start.
        if (on) await prepareForHousehold(db, tablesFor(key));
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
        setMembersFor(null);
        setSync({ state: 'off' });
        await saveMembers(db, null);
        await prepareForHousehold(db); // keep a local copy; reset sync positions
      },
      signOut: async () => {
        await need().auth.signOut();
        householdRef.current = null;
        setHousehold(null);
        setHouseholdKnown(true);
        await saveMembers(db, null);
      },
    };
  }, [sb, db, session, userId, household, householdKnown, members, membersFor, sync, scheduleSync, syncNow, startHousehold]);
}
