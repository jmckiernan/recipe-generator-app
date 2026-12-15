// Loading hooks shared by the Admin pages.

import { useEffect, useState } from 'react';
import { type AdminSettings, parseAdminSettings } from '../../domain/adminSettings';
import { type AdminStats, loadAdminStats } from '../../sync/adminStats';
import { loadSettingRows } from '../../sync/adminControls';
import type { SettingRow } from '../../sync/appSettings';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Load something, again when `key` changes, and on `reload`. While a reload runs the
 * last answer stays on screen; an answer for another key never shows. `error` is the
 * latest attempt's failure, if it failed.
 */
export function useLoad<T>(load: () => Promise<T>, key = '') {
  const [loaded, setLoaded] = useState<{ key: string; data: T }>();
  const [failed, setFailed] = useState<{ attempt: string; error: string }>();
  const [settled, setSettled] = useState<string>();
  const [round, setRound] = useState(0);
  const attempt = `${round}:${key}`;

  useEffect(() => {
    let alive = true;
    // Through a promise, so a loader that throws straight away shows as an error too.
    Promise.resolve()
      .then(load)
      .then((data) => {
        if (!alive) return;
        setLoaded({ key, data });
        setFailed(undefined);
        setSettled(attempt);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setFailed({ attempt, error: message(e) });
        setSettled(attempt);
      });
    return () => {
      alive = false;
    };
    // `load` is a new function each render; `attempt` says when it asks for something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  return {
    data: loaded?.key === key ? loaded.data : undefined,
    error: failed?.attempt === attempt ? failed.error : undefined,
    /** A load (first or again) is under way. */
    loading: settled !== attempt,
    reload: () => setRound((r) => r + 1),
    /** Replace what's shown (e.g. after loading more). */
    setData: (data: T) => setLoaded({ key, data }),
  };
}

/** The saved settings, fresh from Supabase, read the way the server reads them. */
export function useAdminSettings(): { rows?: SettingRow[]; settings?: AdminSettings; error?: string; reload: () => void } {
  const { data, error, reload } = useLoad(loadSettingRows);
  return { rows: data, settings: data ? parseAdminSettings(data) : undefined, error, reload };
}

/** The Stats numbers (cached on the server for a few minutes); undefined until loaded or if they can't be. */
export function useAdminStats(): { stats?: AdminStats; error?: string } {
  const { data, error } = useLoad(loadAdminStats);
  return { stats: data, error };
}
