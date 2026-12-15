// Counts that a signed-in person used the app today ("active" in
// supabase/migrations/0018_feature_use.sql), so the owner dashboard can say how many of
// the people using the app picked Dessert, cooked one, and so on. Once a day, counts
// only. Renders nothing. Mounted once in the root layout.

import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useAppData } from '../state';
import { countUse } from '../sync/featureUse';

export function ActiveCounter() {
  const { household: hh } = useAppData();
  const userId = hh.session?.user.id;
  useEffect(() => {
    if (!userId) return;
    countUse('active');
    // Coming back to the app on a later day counts that day too (once a day either way).
    const sub = AppState.addEventListener('change', (s) => s === 'active' && countUse('active'));
    return () => sub.remove();
  }, [userId]);
  return null;
}
