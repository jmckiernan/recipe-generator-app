// Admin changes reach an open app within seconds: Supabase Realtime says when a row of
// app_settings changes (migration 0019 adds the table to Realtime), and the app reads
// the settings again. Only while the app is in front, so a phone in a pocket doesn't
// keep a connection open. Before 0019 nothing arrives, and the regular check (on start,
// on coming back to the front, and every 5 minutes; src/sync/appSettings.ts) still
// picks changes up.

import type { SupabaseClient } from '@supabase/supabase-js';

/** Saving several settings at once sends several events: read once, this long after the last. */
export const LIVE_SETTLE_MS = 800;

/** The parts of the Supabase client used here. */
export type RealtimeClient = Pick<SupabaseClient, 'channel' | 'removeChannel'>;

export interface SettingsWatch {
  /** Listen (the app came to the front). Does nothing if already listening. */
  start(): void;
  /** Stop listening (the app went to the background). */
  stop(): void;
}

/** Calls `onChange` once, shortly after app_settings changes, while started. */
export function watchAppSettings(sb: RealtimeClient, onChange: () => void, settleMs = LIVE_SETTLE_MS): SettingsWatch {
  let channel: ReturnType<RealtimeClient['channel']> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fire = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      onChange();
    }, settleMs);
  };
  return {
    start() {
      if (channel) return;
      channel = sb.channel('app-settings').on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, fire).subscribe();
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (!channel) return;
      void sb.removeChannel(channel);
      channel = undefined;
    },
  };
}
