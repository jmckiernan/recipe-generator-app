// Is the signed-in person an app admin? Asks the database (is_admin()), which
// checks the app_admins list. Hiding admin screens is only for tidiness: the
// database refuses changes from anyone else either way.

import { useEffect, useState } from 'react';
import { useAppData } from '../state';
import { getSupabase } from './supabase';
import { supabaseSettingsRemote } from './appSettings';

/** undefined while checking, then true or false. */
export function useIsAdmin(): boolean | undefined {
  const { household } = useAppData();
  const userId = household.session?.user.id;
  const [result, setResult] = useState<{ userId?: string; admin: boolean }>();

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !userId) return;
    let live = true;
    supabaseSettingsRemote(sb)
      .isAdmin()
      .then((admin) => live && setResult({ userId, admin }))
      .catch(() => live && setResult({ userId, admin: false }));
    return () => {
      live = false;
    };
  }, [userId]);

  if (!userId) return false;
  return result?.userId === userId ? result.admin : undefined;
}
