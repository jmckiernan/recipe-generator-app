// Invite a friend, the app's network and storage side.
// - loadInvite(): your code and counts from POST /api/referral/me (null = hide the card).
// - Opening /i/<code> saves the code on this device (savePendingInvite).
// - After sign-in, redeemPendingInvite() sends it to POST /api/referral/redeem.
//   The server decides who you are from your login token and checks every rule.

import { Platform } from 'react-native';
import Storage from 'expo-sqlite/kv-store';
import { type InviteInfo, normalizeInviteCode, type RedeemOutcome, redeemOutcome } from '../domain/referral';
import { getSupabase } from './supabase';

const AI_URL = process.env.EXPO_PUBLIC_AI_URL;
const KEY = 'fridgechef-pending-invite';
/** A saved invite is forgotten after this long. */
const PENDING_MAX_MS = 30 * 86_400_000;

// ---------- The code waiting to be used ----------

const web = () => Platform.OS === 'web' && typeof window !== 'undefined';

async function readRaw(): Promise<string | null> {
  try {
    return web() ? window.localStorage.getItem(KEY) : await Storage.getItem(KEY);
  } catch {
    return null;
  }
}

async function writeRaw(value: string | null): Promise<void> {
  try {
    if (web()) {
      if (value === null) window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, value);
    } else if (value === null) await Storage.removeItem(KEY);
    else await Storage.setItem(KEY, value);
  } catch {
    // Private mode or storage full: the invite just won't be remembered.
  }
}

export async function savePendingInvite(code: string, now = Date.now()): Promise<void> {
  await writeRaw(JSON.stringify({ code, at: now }));
}

export async function pendingInvite(now = Date.now()): Promise<string | null> {
  const raw = await readRaw();
  if (!raw) return null;
  try {
    const { code, at } = JSON.parse(raw) as { code?: string; at?: number };
    const c = normalizeInviteCode(code);
    if (c && typeof at === 'number' && now - at < PENDING_MAX_MS) return c;
  } catch {
    // Not ours; fall through and clear it.
  }
  await writeRaw(null);
  return null;
}

export const clearPendingInvite = () => writeRaw(null);

// ---------- Server calls ----------

async function referralPost(action: 'me' | 'redeem', payload: object = {}): Promise<Response | null> {
  if (!AI_URL) return null;
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  if (!token) return null;
  return fetch(`${AI_URL.replace(/\/$/, '')}/referral/${action}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** Your invite code and counts. Null when invites aren't switched on (no migration), or can't be reached. */
export async function loadInvite(): Promise<InviteInfo | null> {
  try {
    const res = await referralPost('me');
    if (!res?.ok) return null;
    const body = (await res.json()) as Partial<InviteInfo> & { available?: boolean };
    if (!body.available || typeof body.code !== 'string') return null;
    return {
      code: body.code,
      joined: Number(body.joined) || 0,
      rewarded: Number(body.rewarded) || 0,
      bonusUntil: typeof body.bonusUntil === 'string' ? body.bonusUntil : null,
      bonusDays: Number(body.bonusDays) || 7,
    };
  } catch {
    return null;
  }
}

// ---------- Redeeming after sign-in ----------

let lastOutcome: RedeemOutcome | undefined;
const listeners = new Set<(o: RedeemOutcome | undefined) => void>();

/** The latest redeem result this app session (for a note on My Plan or the invite page). */
export const latestRedeemOutcome = () => lastOutcome;
export function onRedeemOutcome(fn: (o: RedeemOutcome | undefined) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const inflight = new Map<string, Promise<RedeemOutcome | undefined>>();

/**
 * Sends the saved invite, if any. Keeps it for later when the server can't decide yet.
 * The invite page and the sign-in watcher can both call this at once; they share one request.
 */
export async function redeemPendingInvite(): Promise<RedeemOutcome | undefined> {
  const code = await pendingInvite();
  if (!code) return undefined;
  const running = inflight.get(code);
  if (running) return running;
  const work = sendInvite(code).finally(() => inflight.delete(code));
  inflight.set(code, work);
  return work;
}

async function sendInvite(code: string): Promise<RedeemOutcome | undefined> {
  let outcome: RedeemOutcome;
  try {
    const res = await referralPost('redeem', { code });
    if (!res) return undefined;
    const body = (await res.json().catch(() => null)) as { message?: string; error?: string; result?: string } | null;
    outcome = redeemOutcome(res.status, body);
  } catch {
    outcome = redeemOutcome(0, null);
  }
  if (outcome.done) await clearPendingInvite();
  if (outcome.message) {
    lastOutcome = outcome;
    listeners.forEach((fn) => fn(outcome));
  }
  return outcome;
}
