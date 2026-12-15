// Keeps analytics (lib/analytics) in step with the app: who's signed in (account id
// only), which screen is open on phones, and a pause while an admin is signed in, so the
// owner's own use never counts. Renders nothing; mounted once in the root layout.
// With analytics off (no key, or development) it does nothing, not even the admin check.

import { useEffect, useRef } from 'react';
import { usePathname } from 'expo-router';
import { useAppData } from '../state';
import { useIsAdmin } from '../sync/useIsAdmin';
import { analyticsOn, forgetUser, identifyUser, pauseAnalytics, trackScreen } from '../lib/analytics';

export function AnalyticsSync() {
  return analyticsOn() ? <Sync /> : null;
}

function Sync() {
  const { household } = useAppData();
  const userId = household.session?.user.id;
  const admin = useIsAdmin();
  const pathname = usePathname();
  const lastUser = useRef<string | undefined>(undefined);

  useEffect(() => {
    trackScreen(pathname);
  }, [pathname]);

  // Paused from sign-in until the database says this account isn't an admin.
  useEffect(() => {
    pauseAnalytics(admin !== false);
  }, [admin]);

  useEffect(() => {
    if (userId && userId !== lastUser.current) identifyUser(userId);
    else if (!userId && lastUser.current) forgetUser();
    lastUser.current = userId;
  }, [userId]);

  return null;
}
