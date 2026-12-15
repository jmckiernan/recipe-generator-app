// Admin → Revenue and Admin → Billing talk to the server (netlify/functions/admin.mts),
// sending the admin's login token. The server checks the admin itself and reads
// Stripe with keys the app never sees.

import type { BillingSetup, PromoCodeRow, Revenue, UserPayments } from '../domain/adminBilling';
import { getSupabase } from './supabase';

const AI_URL = process.env.EXPO_PUBLIC_AI_URL;

export async function adminRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!AI_URL) throw new Error('This needs the hosted web app (EXPO_PUBLIC_AI_URL).');
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  if (!token) throw new Error('Sign in first (Taste → Household).');
  let res: Response;
  try {
    res = await fetch(`${AI_URL.replace(/\/$/, '')}/admin/${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
    });
  } catch {
    throw new Error('Couldn’t reach the server. Check your connection and try again.');
  }
  let body: (T & { error?: string }) | undefined;
  try {
    body = await res.json();
  } catch {
    // Not JSON (e.g. the function isn't deployed yet): the message below.
  }
  if (!res.ok || !body || body.error) {
    throw new Error(body?.error ?? (res.status === 404 ? 'The server doesn’t have this yet: deploy the latest version to Netlify.' : `Not available right now (${res.status}).`));
  }
  return body;
}

/** Revenue from Stripe; the server keeps it 2 minutes unless `fresh`. */
export const loadRevenue = (fresh = false) => adminRequest<Revenue>(`revenue${fresh ? '?fresh=1' : ''}`);

/** The Stripe setup (whether each key is set, never the key) and the promotion codes. */
export const loadBillingSetup = () => adminRequest<BillingSetup>('billing');

/** One person's recent payments. */
export const loadUserPayments = (userId: string) => adminRequest<UserPayments>(`payments?user=${encodeURIComponent(userId)}`);

/** Makes a promotion code in Stripe (body from promoRequest()). */
export async function createPromoCode(body: Record<string, unknown>): Promise<PromoCodeRow> {
  return (await adminRequest<{ promo: PromoCodeRow }>('promo', { method: 'POST', body: JSON.stringify(body) })).promo;
}

/** Turns a promotion code on or off. */
export async function setPromoCodeActive(id: string, active: boolean): Promise<PromoCodeRow> {
  return (await adminRequest<{ promo: PromoCodeRow }>('promo', { method: 'POST', body: JSON.stringify({ op: 'active', id, active }) })).promo;
}
