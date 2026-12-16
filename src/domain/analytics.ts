// Product analytics (PostHog): the events the app sends, their properties, and what's
// scrubbed before anything leaves the device. Pure, so it's tested without React Native
// (__tests__/analytics.test.ts). The SDKs and the on/off switch live in lib/analytics.
//
// Never sent:
// - the words on a tapped element (an allergy chip, a household member's name, a food) or
//   its text-bearing attributes (aria-label, title, alt, placeholder, value…): web clicks
//   record only the element types and positions (scrubEventProperties);
// - email addresses: scrubbed from every text property, and from session replays;
// - anything typed into a field (session replay masks inputs), and text marked private
//   (a testID starting with REPLAY_PRIVATE, e.g. the household invite code);
// - admin pages, and anything while an admin is signed in (the owner's own testing
//   would skew the numbers, and admin pages show other people's accounts).
// Signed-in people are known by their account id only, never their email.

import type { ShareTargetId } from './shareTargets';

export type Store = 'amazon' | 'walmart' | 'instacart' | 'other';

/** How something left the share menu: an app or site, the system share sheet, or copied. */
export type ShareHow = ShareTargetId | 'share_sheet' | 'copied';

/** Where in the app a store link was tapped. */
export type LinkPlacement = 'recipe_gear' | 'gear_wishlist' | 'kitchen_basics' | 'protein_powder' | 'grocery_list';

/** Where the link goes: a hand-picked product page, a store search, a shoppable list, or the store's home page. */
export type LinkDestination = 'product' | 'search' | 'list' | 'home';

/** `store_link_clicked`: someone tapped a link to an outside store. */
export interface StoreClick {
  store: Store;
  placement: LinkPlacement;
  destination: LinkDestination;
  /** The link carries an affiliate id (Amazon `tag=`, Walmart's Impact link). */
  tagged: boolean;
  /** The gear item (an id from domain/equipment), when the link is for one. */
  item: string | null;
  /** The recipe the link was shown on, if any. */
  recipe_id: string | null;
}

/** Every custom event and its properties. Screen views and web autocapture come from the SDKs. */
export interface AnalyticsEvents {
  store_link_clicked: StoreClick;
  /** AI recipe ideas came back (ai/client generateRecipes). */
  recipe_ideas_generated: {
    count: number;
    style: string;
    meal: string | null;
    /** They typed what they're in the mood for. */
    typed_request: boolean;
    /** How many foods were in their kitchen. */
    food_count: number;
  };
  /** A trip was saved in Trip mode (src/app/trip.tsx). */
  trip_saved: {
    nights: number;
    /** Dinners planned before leaving. */
    days_before: number;
    /** Foods that won't last the trip. */
    at_risk: number;
  };
  /**
   * A recipe went out from the share menu (components/ShareMenu): to an app or site
   * (messages, whatsapp, email, facebook, pinterest, x), the system share sheet, or copied.
   */
  recipe_shared: { recipe_id: string; how: ShareHow };
  /** Stripe checkout opened for a plan (sync/billing billingLink). */
  checkout_started: { period: string; tier: string };
}

export type AnalyticsEvent = keyof AnalyticsEvents;

const hostOf = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, '');
const onDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

function parse(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

/** Walmart affiliate links wrap the real page: goto.walmart.com/c/…?u=<page>. */
function unwrapWalmart(u: URL): URL {
  if (hostOf(u) !== 'goto.walmart.com') return u;
  return parse(u.searchParams.get('u') ?? '') ?? u;
}

export function storeOf(url: string): Store {
  const u = parse(url);
  if (!u) return 'other';
  const host = hostOf(u);
  if (onDomain(host, 'amazon.com') || host === 'amzn.to') return 'amazon';
  if (onDomain(host, 'walmart.com')) return 'walmart';
  if (onDomain(host, 'instacart.com')) return 'instacart';
  return 'other';
}

function destinationOf(store: Store, url: string): LinkDestination {
  const u = parse(url);
  if (!u) return 'home';
  const page = store === 'walmart' ? unwrapWalmart(u) : u;
  const path = page.pathname;
  if (store === 'amazon') {
    if (/^\/(?:[^/]+\/)?dp\/|^\/gp\/product\//.test(path)) return 'product';
    if (path === '/s' || path.startsWith('/s/')) return 'search';
    return 'home';
  }
  if (store === 'walmart') {
    if (path.startsWith('/ip/')) return 'product';
    if (path.startsWith('/search')) return 'search';
    return 'home';
  }
  if (store === 'instacart') return path === '/' || path === '' ? 'home' : 'list';
  return 'home';
}

/** True when the link pays a commission: Amazon's `tag=` or Walmart's Impact wrapper. */
export function isTagged(url: string): boolean {
  const u = parse(url);
  if (!u) return false;
  const store = storeOf(url);
  if (store === 'amazon') return !!u.searchParams.get('tag');
  if (store === 'walmart') return hostOf(u) === 'goto.walmart.com';
  return false;
}

/** The `store_link_clicked` properties for a link. */
export function storeClick(url: string, placement: LinkPlacement, extra: { item?: string; recipeId?: string } = {}): StoreClick {
  const store = storeOf(url);
  return {
    store,
    placement,
    destination: destinationOf(store, url),
    tagged: isTagged(url),
    item: extra.item ?? null,
    recipe_id: extra.recipeId ?? null,
  };
}

// ---------- Screens ----------

// Dynamic routes in src/app, so screens group by kind ("/recipe/[id]"), not by every id.
const DYNAMIC_ROUTES: [RegExp, string][] = [
  [/^\/recipe\/[^/]+$/, '/recipe/[id]'],
  [/^\/cook\/[^/]+$/, '/cook/[id]'],
  [/^\/i\/[^/]+$/, '/i/[code]'],
  [/^\/admin\/user\/[^/]+$/, '/admin/user/[id]'],
  [/^\/admin\/bank\/[^/]+$/, '/admin/bank/[id]'],
];

/** "/recipe/abc123" → "/recipe/[id]"; static paths stay as they are. */
export function screenName(pathname: string): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  for (const [re, name] of DYNAMIC_ROUTES) if (re.test(path)) return name;
  return path;
}

/** Admin pages are never tracked or recorded. */
export function isPrivatePath(pathname: string): boolean {
  return /^\/admin(?:\/|$)/.test(pathname);
}

// ---------- Scrubbing ----------

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;

/** Hides email addresses in a piece of text (a URL, a button's text, a replay's text). */
export function scrubText(text: string): string {
  return text.replace(EMAIL, '[email]');
}

/**
 * Text whose testID starts with this is hidden in web session replays (react-native-web
 * renders testID as data-testid). For things like the household invite code.
 */
export const REPLAY_PRIVATE = 'replay-private';

type Json = string | number | boolean | null | undefined | Json[] | { [key: string]: Json };

/** scrubText on every string in an event's properties, however deep. */
export function scrubProperties<T>(value: T): T {
  const walk = (v: Json): Json => {
    if (typeof v === 'string') return scrubText(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out: { [key: string]: Json } = {};
      for (const [k, x] of Object.entries(v)) out[k] = walk(x);
      return out;
    }
    return v;
  };
  return walk(value as Json) as T;
}

// ---------- Clicks ----------

/**
 * PostHog's click events (posthog-js autocapture, rage clicks, dead clicks and swipes, copy;
 * posthog-react-native touch autocapture). Their elements are stripped like any other
 * event's; this list is for tests and docs.
 */
export const CLICK_EVENTS = ['$autocapture', '$rageclick', '$dead_click', '$dead_swipe', '$copy_autocapture'] as const;

/**
 * Event properties that carry what's on or in an element: its text, copied text, a field's
 * value, or the link it goes to. Never sent.
 */
const ELEMENT_CONTENT = ['$el_text', '$selected_content', '$input_value', '$external_click_url'];

// An HTML tag ("button") or a React Native component name ("Pressable"): code, not text.
const TAG = /^[A-Za-z][A-Za-z0-9-]{0,63}$/;

type Props = Record<string, unknown>;

/** One element of `$elements`, down to its tag and position: no text, classes or attributes. */
function bareElement(el: unknown): Props {
  const e = (el && typeof el === 'object' ? el : {}) as Props;
  const out: Props = { tag_name: typeof e.tag_name === 'string' && TAG.test(e.tag_name) ? e.tag_name : '' };
  for (const k of ['nth_child', 'nth_of_type']) if (Number.isInteger(e[k])) out[k] = e[k];
  return out;
}

/**
 * `$elements_chain` down to each element's tag and position. The chain is
 * `tag.class:key="value"key="value";tag…` (posthog-js elementsToString, quotes in values
 * escaped as \"). Only a tag that looks like one and the numeric nth-child / nth-of-type
 * are kept, so a chain that can't be read cleanly gives "" rather than any of its text.
 */
export function bareElementsChain(chain: string): string {
  const out: string[] = [];
  let i = 0;
  while (i < chain.length) {
    const colon = chain.indexOf(':', i);
    if (colon < 0) return '';
    const tag = chain.slice(i, colon).split('.')[0];
    const attrs: Record<string, string> = {};
    i = colon + 1;
    while (i < chain.length && chain[i] !== ';') {
      const eq = chain.indexOf('="', i);
      if (eq < 0) return '';
      const key = chain.slice(i, eq);
      let j = eq + 2;
      let value = '';
      while (j < chain.length && chain[j] !== '"') {
        if (chain[j] === '\\' && chain[j + 1] === '"') {
          value += '"';
          j += 2;
        } else value += chain[j++];
      }
      if (j >= chain.length) return '';
      attrs[key] = value;
      i = j + 1;
    }
    i++; // the ';'
    let el = `${TAG.test(tag) ? tag : ''}:`;
    for (const k of ['nth-child', 'nth-of-type']) if (/^\d+$/.test(attrs[k] ?? '')) el += `${k}="${attrs[k]}"`;
    out.push(el);
  }
  return out.join(';');
}

/** A click's elements down to tags and positions, and its text-bearing properties removed. */
export function stripElementText<T>(props: T): T {
  if (!props || typeof props !== 'object') return props;
  const out: Props = { ...(props as Props) };
  for (const k of ELEMENT_CONTENT) delete out[k];
  if ('$elements' in out) out.$elements = Array.isArray(out.$elements) ? out.$elements.map(bareElement) : [];
  if ('$elements_chain' in out) out.$elements_chain = typeof out.$elements_chain === 'string' ? bareElementsChain(out.$elements_chain) : '';
  return out as T;
}

/** What `before_send` does to every event's properties on the web and phones. */
export function scrubEventProperties<T>(props: T): T {
  return stripElementText(scrubProperties(props));
}
