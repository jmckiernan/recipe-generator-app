// Supabase client for household sharing. Configure in .env.local:
//   EXPO_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
//   EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon / publishable key>
// The anon key is designed to ship in apps; row-level security (supabase/migrations)
// is what keeps each household's data private. Without these, household features hide.

import { AppState, Platform } from 'react-native';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Storage from 'expo-sqlite/kv-store';

const URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = (): boolean => Boolean(URL && KEY);

let client: SupabaseClient | null | undefined;

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  if (!URL || !KEY) return (client = null);
  client = createClient(URL, KEY, {
    auth: {
      // Phones keep the login in the app's SQLite key-value store. The web uses the
      // browser's localStorage, which every tab can read (the SQLite store is one tab at a time).
      storage: Platform.OS === 'web' ? undefined : Storage,
      persistSession: true,
      autoRefreshToken: true,
      // On the web, Google sign-in and email links come back to the site with a
      // one-time code in the address; the client exchanges it for a session (PKCE).
      detectSessionInUrl: Platform.OS === 'web',
      flowType: Platform.OS === 'web' ? 'pkce' : 'implicit',
    },
  });
  // Keep the login fresh only while the app is open.
  const c = client;
  AppState.addEventListener('change', (state) => {
    if (state === 'active') c.auth.startAutoRefresh();
    else c.auth.stopAutoRefresh();
  });
  return client;
}
