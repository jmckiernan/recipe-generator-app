// Invite a friend, the app's side: invite links, the counts line, and whether a
// free week from an invite is running. Pure, so it's tested without the app.
// The server half (codes, redeeming, the rules) is server/referral.ts.

import { siteOrigin } from './shareLink';

/** Same shape as the server and database check: 6–20 lower-case letters and digits. */
export function normalizeInviteCode(raw: unknown): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== 'string') return null;
  const c = v.trim().toLowerCase();
  return /^[a-z0-9]{6,20}$/.test(c) ? c : null;
}

/** https://site/i/<code> */
export const inviteUrl = (origin: string, code: string) => `${siteOrigin(origin)}/i/${encodeURIComponent(code)}`;

/** What the share sheet sends. */
export function inviteMessage(url: string, bonusDays = 7): string {
  const week = bonusDays === 7 ? 'a free week' : `${bonusDays} free days`;
  return `I use FridgeChef to figure out what to cook with what's in my fridge. Sign up with my link and we both get ${week} of the paid plan: ${url}`;
}

/** "2 friends joined · 2 free weeks earned", or a nudge when no one has yet. */
export function inviteCountsLine(joined: number, rewarded: number): string {
  if (joined <= 0) return 'No friends have joined yet.';
  const friends = `${joined} friend${joined === 1 ? '' : 's'} joined`;
  return `${friends} · ${rewarded} free week${rewarded === 1 ? '' : 's'} earned`;
}

/** The free week is running: bonus_until is in the future. */
export function bonusActive(bonusUntil: string | null | undefined, now: Date): boolean {
  if (!bonusUntil) return false;
  const t = Date.parse(bonusUntil);
  return Number.isFinite(t) && t > now.getTime();
}

const longDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** "Free week from inviting a friend: until Dec 20, 2026", while it runs. */
export function bonusLine(bonusUntil: string | null | undefined, now: Date): string | undefined {
  if (!bonusActive(bonusUntil, now)) return undefined;
  return `Free week from inviting a friend: until ${longDate(new Date(bonusUntil!))}`;
}

/** What POST /api/referral/me returns. */
export interface InviteInfo {
  code: string;
  joined: number;
  rewarded: number;
  bonusUntil: string | null;
  bonusDays: number;
}

/** Outcome of redeeming the stored invite after sign-in. */
export interface RedeemOutcome {
  /** True when the server gave a final answer: forget the stored code. */
  done: boolean;
  ok: boolean;
  message?: string;
}

/**
 * What to do with an answer from POST /api/referral/redeem.
 * - 2xx: applied (or already was). Done.
 * - 503 (invites not switched on yet), 401, 5xx, network: keep the code, try later.
 * - "confirm your email": keep it; it can work once they confirm.
 * - Any other 4xx (not valid, own code, already used another, account too old): done.
 */
export function redeemOutcome(status: number, body: { message?: string; error?: string; result?: string } | null): RedeemOutcome {
  if (status >= 200 && status < 300) return { done: true, ok: true, message: body?.message };
  if (status === 401 || status === 503 || status === 429 || status >= 500 || status === 0) return { done: false, ok: false };
  if (body?.result === 'email_unconfirmed') return { done: false, ok: false, message: body.error };
  return { done: true, ok: false, message: body?.error };
}
