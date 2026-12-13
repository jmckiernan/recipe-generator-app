// Asks the server (netlify/functions/delivery.mts) whether the Instacart list page
// is set up, and for a list page link. Any failure (not set up, signed out, offline,
// phones without a server) returns null, and the app uses copy + search links instead.

import type { DeliveryItem } from '../domain/delivery';
import { getSupabase } from './supabase';

const API_URL = process.env.EXPO_PUBLIC_AI_URL;
const base = () => (API_URL ? API_URL.replace(/\/$/, '') : null);

/** True when the server has INSTACART_API_KEY. */
export async function instacartReady(): Promise<boolean> {
  const b = base();
  if (!b) return false;
  try {
    const res = await fetch(`${b}/delivery/status`, { signal: AbortSignal.timeout(6_000) });
    if (!res.ok) return false;
    return (await res.json())?.instacart === true;
  } catch {
    return false;
  }
}

/** A shoppable Instacart list page for these items, or null to fall back. */
export async function instacartListUrl(items: DeliveryItem[]): Promise<string | null> {
  const b = base();
  if (!b || !items.length) return null;
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token;
  try {
    const res = await fetch(`${b}/delivery/instacart`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ items }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const url = (await res.json())?.url;
    return typeof url === 'string' && url.startsWith('https://') ? url : null;
  } catch {
    return null;
  }
}
