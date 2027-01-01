// Instacart shoppable list page (feature 12, layer 2), via the Instacart Developer
// Platform's "Create shopping list page" endpoint:
//   POST {base}/idp/v1/products/products_link   (Authorization: Bearer <key>)
//   docs: https://docs.instacart.com/developer_platform_api/api/products/create_shopping_list_page
// It returns { products_link_url }, a page where the shopper picks a store and
// adds everything to their cart.
//
// Not set up (no INSTACART_API_KEY) → 503, and the app falls back to copying the
// list and the per-item search links. Tests use a fake fetch; nothing here is
// called for real in tests.

export const INSTACART_PRODUCTION = 'https://connect.instacart.com';
export const INSTACART_DEVELOPMENT = 'https://connect.dev.instacart.tools';

export interface Reply {
  status: number;
  body: { url?: string; error?: string; instacart?: boolean };
}

export interface ListItemIn {
  name: string;
  quantity?: number;
  unit?: string;
  label?: string;
}

export interface InstacartConfig {
  apiKey?: string;
  /** Defaults to production. Development keys only work against https://connect.dev.instacart.tools. */
  baseUrl?: string;
  /** The site's address, sent as partner_linkback_url so the page links back to Already Dinner. */
  siteUrl?: string;
}

export const NOT_SET_UP = 'Instacart is not set up yet.';
const MAX_ITEMS = 100;

/** Clean up what the app sent: names only, trimmed and capped, amounts when they're sane numbers. */
export function cleanItems(body: unknown): ListItemIn[] | null {
  const raw = (body as { items?: unknown })?.items;
  if (!Array.isArray(raw)) return null;
  const out: ListItemIn[] = [];
  for (const r of raw.slice(0, MAX_ITEMS)) {
    const o = r as Record<string, unknown>;
    const name = typeof o?.name === 'string' ? o.name.trim().slice(0, 120) : '';
    if (!name) continue;
    const q = typeof o.quantity === 'number' && Number.isFinite(o.quantity) && o.quantity > 0 && o.quantity < 1000 ? o.quantity : undefined;
    const unit = typeof o.unit === 'string' && /^[a-z ]{1,20}$/i.test(o.unit) ? o.unit.toLowerCase() : undefined;
    const label = typeof o.label === 'string' ? o.label.trim().slice(0, 160) : undefined;
    out.push({ name, ...(q !== undefined ? { quantity: q } : {}), ...(unit ? { unit } : {}), ...(label ? { label } : {}) });
  }
  return out;
}

/**
 * The request body for products_link. Plain counts ("6 eggs") go in
 * line_item_measurements with the documented default unit "each". Other units
 * ("2 lb") go in display_text only: Instacart accepts just the units on its
 * own list, and a wrong one breaks quantity matching.
 */
export function instacartBody(items: ListItemIn[], siteUrl?: string) {
  return {
    title: 'Already Dinner shopping list',
    link_type: 'shopping_list',
    expires_in: 30,
    line_items: items.map((i) => ({
      name: i.name,
      ...(i.label && i.label !== i.name ? { display_text: i.label } : {}),
      ...(i.quantity !== undefined && !i.unit ? { line_item_measurements: [{ quantity: i.quantity, unit: 'each' }] } : {}),
    })),
    ...(siteUrl ? { landing_page_configuration: { partner_linkback_url: siteUrl } } : {}),
  };
}

/** Is the Instacart list page turned on? (No key → no.) */
export function deliveryStatus(cfg: InstacartConfig): Reply {
  return { status: 200, body: { instacart: Boolean(cfg.apiKey) } };
}

export async function createInstacartList(cfg: InstacartConfig, body: unknown, fetcher: typeof fetch = fetch): Promise<Reply> {
  if (!cfg.apiKey) return { status: 503, body: { error: NOT_SET_UP } };
  const items = cleanItems(body);
  if (!items) return { status: 400, body: { error: 'Send { items: [...] }.' } };
  if (!items.length) return { status: 400, body: { error: 'Nothing to send: the list is empty.' } };
  const base = (cfg.baseUrl || INSTACART_PRODUCTION).replace(/\/$/, '');
  try {
    const res = await fetcher(`${base}/idp/v1/products/products_link`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${cfg.apiKey}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(instacartBody(items, cfg.siteUrl)),
      signal: AbortSignal.timeout(10_000),
    });
    const out = (await res.json().catch(() => ({}))) as { products_link_url?: unknown };
    if (!res.ok || typeof out.products_link_url !== 'string' || !/^https:\/\//.test(out.products_link_url)) {
      console.error('instacart products_link failed', res.status);
      return { status: 502, body: { error: 'Instacart didn’t make a list page. Try again in a minute.' } };
    }
    return { status: 200, body: { url: out.products_link_url } };
  } catch (e) {
    console.error('instacart products_link error', e);
    return { status: 502, body: { error: 'Couldn’t reach Instacart. Try again in a minute.' } };
  }
}
