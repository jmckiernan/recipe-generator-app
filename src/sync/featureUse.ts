// How often features are used, for the owner dashboard: counts only, one per person per
// day per feature (supabase/migrations/0018_feature_use.sql). No recipes, foods or text
// leave the phone, and nothing is counted for someone who isn't signed in.
//
// Fire and forget: counting never waits, never shows an error, and stops for the session
// once the server says it doesn't have the table yet (before 0018 runs).

import { getSupabase } from './supabase';

/** The features counted. 0018's count_feature() refuses any other name. */
export const COUNTED_FEATURES = [
  'active',
  'meal_dessert',
  'sweet_card_seen',
  'sweet_card_tap',
  'week_treat',
  'prep_treat',
  'cooked',
  'cooked_dessert',
] as const;
export type CountedFeature = (typeof COUNTED_FEATURES)[number];

/** Counted once a day however often they happen: the dashboard counts people for these. */
const ONCE_A_DAY: CountedFeature[] = ['active', 'sweet_card_seen'];

export interface UseCounterDeps {
  /** Calls count_feature; undefined when nobody is signed in or Supabase isn't set up. */
  send: (feature: CountedFeature) => Promise<{ error: { code?: string; message: string } | null } | undefined>;
  now?: () => Date;
}

/** The function isn't there yet: 0018 hasn't run on this project. */
const notMigrated = (e: { code?: string; message: string }) =>
  e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(e.message);

export function makeUseCounter(deps: UseCounterDeps) {
  const sent = new Set<string>();
  let off = false;
  return async function count(feature: CountedFeature): Promise<void> {
    if (off) return;
    if (ONCE_A_DAY.includes(feature)) {
      const key = `${(deps.now?.() ?? new Date()).toISOString().slice(0, 10)}:${feature}`;
      if (sent.has(key)) return;
      sent.add(key);
    }
    try {
      const res = await deps.send(feature);
      if (res?.error && notMigrated(res.error)) off = true;
    } catch {
      // Offline, or the server is down: this one isn't counted.
    }
  };
}

const counter = makeUseCounter({
  async send(feature) {
    const sb = getSupabase();
    if (!sb) return undefined;
    const { data } = await sb.auth.getSession();
    if (!data.session) return undefined;
    const { error } = await sb.rpc('count_feature', { p_feature: feature });
    return { error };
  },
});

/** Count one use of a feature, in the background. */
export function countUse(feature: CountedFeature): void {
  void counter(feature);
}
