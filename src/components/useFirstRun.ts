// Opens the first-run setup (src/app/setup.tsx) once, on a truly fresh start.
// Used by Tonight, the screen the app opens on. See domain/firstRun for who gets it.
// A link opened straight to another screen (an invite, a shared recipe) has Tonight
// under it; the setup waits until Tonight is in front, so it never covers that screen.

import { useEffect } from 'react';
import { router, useIsFocused } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { firstRunSignals, setFirstRunState } from '../db/firstRun';
import { shouldOfferFirstRun } from '../domain/firstRun';
import { getSupabase } from '../sync/supabase';

/** Checked once per app start, so coming back to Tonight never re-opens it. */
let checked = false;

async function signedIn(): Promise<boolean> {
  const sb = getSupabase();
  if (!sb) return false;
  try {
    // Reads the session saved on this device; no network needed.
    return !!(await sb.auth.getSession()).data.session;
  } catch {
    return false;
  }
}

export function useFirstRunRedirect() {
  const db = useSQLiteContext();
  const { ready, household } = useAppData();
  const inHousehold = !!household.household;
  const inFront = useIsFocused();
  useEffect(() => {
    if (!ready || !inFront || checked) return;
    checked = true;
    (async () => {
      const signals = await firstRunSignals(db, inHousehold || (await signedIn()));
      if (!shouldOfferFirstRun(signals)) return;
      // Only once: closing the app halfway doesn't bring it back.
      await setFirstRunState(db, 'shown');
      router.push('/setup');
    })().catch(() => {});
  }, [ready, inFront, db, inHousehold]);
}
