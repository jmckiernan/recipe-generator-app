// "What people look for", for the owner dashboard (Admin → Stats): recipe searches that
// found nothing, restaurants asked about for copycat ideas, and the sites of pasted recipe
// and video links (supabase/migrations/0025_search_interest.sql). Never linked to the
// account: the server keeps only a keyed hash per term, and the dashboard shows a term
// once 3 or more people asked for it. Terms are cleaned here before they leave
// (domain/interest), and only signed-in people are counted, as with feature counts.
//
// Fire and forget, like sync/featureUse: counting never waits, never shows an error, sends
// each term once per session, and stops for the session once the server says it doesn't
// have the function yet (before 0025 runs).

import { getSupabase } from './supabase';
import { interestTerm, type InterestKind } from '../domain/interest';

export interface InterestCounterDeps {
  /** Calls count_interest; undefined when nobody is signed in or Supabase isn't set up. */
  send: (kind: InterestKind, term: string) => Promise<{ error: { code?: string; message: string } | null } | undefined>;
}

/** The function isn't there yet: 0025 hasn't run on this project. */
const notMigrated = (e: { code?: string; message: string }) =>
  e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(e.message);

export function makeInterestCounter(deps: InterestCounterDeps) {
  const sent = new Set<string>();
  let off = false;
  return async function count(kind: InterestKind, raw: string): Promise<void> {
    if (off) return;
    const term = interestTerm(kind, raw);
    if (!term) return;
    const key = `${kind}:${term}`;
    if (sent.has(key)) return;
    sent.add(key);
    try {
      const res = await deps.send(kind, term);
      if (res?.error && notMigrated(res.error)) off = true;
    } catch {
      // Offline, or the server is down: this one isn't counted.
    }
  };
}

const counter = makeInterestCounter({
  async send(kind, term) {
    const sb = getSupabase();
    if (!sb) return undefined;
    const { data } = await sb.auth.getSession();
    if (!data.session) return undefined;
    const { error } = await sb.rpc('count_interest', { p_kind: kind, p_term: term });
    return { error };
  },
});

/** Count what someone looked for, in the background. The term is cleaned first, or dropped. */
export function countInterest(kind: InterestKind, raw: string): void {
  void counter(kind, raw);
}
