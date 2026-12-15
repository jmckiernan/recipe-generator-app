// What Admin → Content shows in the app: an announcement banner, a note on the
// Upgrade card, and the shop links (on or off, and the affiliate ids). Saved in
// Supabase app_settings; phones keep a copy, which open apps refresh within seconds of
// a change (src/sync/appSettingsLive.ts) and others when they next open
// (src/sync/appSettings.ts). Anything missing or odd keeps its default, so a bad
// value can't break a screen. Only the app reads these; the server doesn't need them.

import { amazonTagFrom, type AffiliateIds } from './affiliate';
import { walmartAffiliateFrom, type WalmartAffiliate } from './delivery';

export const CONTENT_KEYS = { announcement: 'announcement', upgradeNote: 'upgrade_note', shopLinks: 'shop_links' } as const;

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// ---------- Announcement ----------

export const ANNOUNCEMENT_MAX = 300;
export const LINK_LABEL_MAX = 40;

export interface Announcement {
  on: boolean;
  /** Changes when the words change, so a banner someone closed comes back for new news. */
  id: string;
  message: string;
  /** Spanish; empty = the English message. */
  messageEs: string;
  tone: 'info' | 'warning';
  /** https://… or a screen in the app ("/my-plan"); empty = no link. */
  linkUrl: string;
  linkLabel: string;
  linkLabelEs: string;
  /** Hide it after this time (ISO); null = until you turn it off. */
  until: string | null;
  /** People can close it (it stays closed on that phone until the words change). */
  dismissable: boolean;
}

export const DEFAULT_ANNOUNCEMENT: Announcement = {
  on: false,
  id: '',
  message: '',
  messageEs: '',
  tone: 'info',
  linkUrl: '',
  linkLabel: '',
  linkLabelEs: '',
  until: null,
  dismissable: true,
};

/** A link the banner may open: a web page over https, or a screen in the app. */
export function safeLink(v: unknown): string {
  const t = text(v, 500);
  if (/^\/[A-Za-z0-9/_\-?=&.%]*$/.test(t) && !t.startsWith('//')) return t;
  try {
    const u = new URL(t);
    return u.protocol === 'https:' && u.hostname ? u.toString() : '';
  } catch {
    return '';
  }
}

export function parseAnnouncement(v: unknown): Announcement {
  const o = obj(v);
  if (!o) return { ...DEFAULT_ANNOUNCEMENT };
  const until = typeof o.until === 'string' && Number.isFinite(Date.parse(o.until)) ? new Date(Date.parse(o.until)).toISOString() : null;
  return {
    on: o.on === true,
    id: text(o.id, 40),
    message: text(o.message, ANNOUNCEMENT_MAX),
    messageEs: text(o.messageEs, ANNOUNCEMENT_MAX),
    tone: o.tone === 'warning' ? 'warning' : 'info',
    linkUrl: safeLink(o.linkUrl),
    linkLabel: text(o.linkLabel, LINK_LABEL_MAX),
    linkLabelEs: text(o.linkLabelEs, LINK_LABEL_MAX),
    until,
    dismissable: o.dismissable !== false,
  };
}

/** Showing now: switched on, has words, and not past its end. */
export function announcementLive(a: Announcement, now: number): boolean {
  return a.on && a.message !== '' && (a.until === null || now < Date.parse(a.until));
}

/** The words for this language (Spanish falls back to English). */
export function announcementText(a: Announcement, lang: string): { message: string; linkLabel: string } {
  const es = lang === 'es';
  return {
    message: (es && a.messageEs) || a.message,
    linkLabel: (es && a.linkLabelEs) || a.linkLabel,
  };
}

/** A new id for new words; the same id when only the switch, end time or tone changed. */
export function announcementId(saved: Announcement, next: Pick<Announcement, 'message' | 'messageEs' | 'linkUrl'>, now: number): string {
  const same = saved.id && saved.message === next.message && saved.messageEs === next.messageEs && saved.linkUrl === next.linkUrl;
  return same ? saved.id : now.toString(36);
}

// ---------- Upgrade note ----------

export const UPGRADE_NOTE_MAX = 200;

export interface UpgradeNote {
  /** A line on the Upgrade card ("Spring sale: use code SPRING"); empty = none. */
  message: string;
  messageEs: string;
}

export const DEFAULT_UPGRADE_NOTE: UpgradeNote = { message: '', messageEs: '' };

export function parseUpgradeNote(v: unknown): UpgradeNote {
  const o = obj(v);
  return o ? { message: text(o.message, UPGRADE_NOTE_MAX), messageEs: text(o.messageEs, UPGRADE_NOTE_MAX) } : { ...DEFAULT_UPGRADE_NOTE };
}

export const upgradeNoteText = (n: UpgradeNote, lang: string) => (lang === 'es' && n.messageEs) || n.message;

// ---------- Shop links ----------

export interface ShopLinks {
  /** "Get the gear" links on recipes and the gear wishlist. */
  gear: boolean;
  /** Protein powder options on high-protein recipes. */
  proteinPowder: boolean;
  /** Walmart search links in "Send to…" on the shopping list. */
  walmartGrocery: boolean;
  /** Amazon Associates tracking id; empty = the build's (EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG). */
  amazonTag: string;
  /** Walmart (Impact) ids; all three empty = the build's. */
  walmart: Required<WalmartAffiliate>;
}

export const DEFAULT_SHOP_LINKS: ShopLinks = {
  gear: true,
  proteinPowder: true,
  walmartGrocery: true,
  amazonTag: '',
  walmart: { publisherId: '', adId: '', campaignId: '' },
};

export function parseShopLinks(v: unknown): ShopLinks {
  const o = obj(v);
  if (!o) return { ...DEFAULT_SHOP_LINKS, walmart: { ...DEFAULT_SHOP_LINKS.walmart } };
  const w = obj(o.walmart) ?? {};
  const walmart = { publisherId: text(w.publisherId, 40), adId: text(w.adId, 40), campaignId: text(w.campaignId, 40) };
  return {
    gear: o.gear !== false,
    proteinPowder: o.proteinPowder !== false,
    walmartGrocery: o.walmartGrocery !== false,
    // Kept only when it looks like an id; anything else falls back to the build's.
    amazonTag: amazonTagFrom(text(o.amazonTag, 64)) ?? '',
    walmart: walmartAffiliateFrom(walmart) ?? { publisherId: '', adId: '', campaignId: '' },
  };
}

/** The ids links use: Admin's where set, otherwise the build's. */
export function affiliateIds(s: ShopLinks, build: AffiliateIds): AffiliateIds {
  return {
    amazonTag: s.amazonTag || build.amazonTag,
    walmart: s.walmart.publisherId ? s.walmart : build.walmart,
  };
}

/** Why an id typed in Admin won't be used, or undefined when it's fine (blank is fine). */
export function shopIdProblem(kind: 'amazon' | 'walmart', v: { amazonTag?: string; walmart?: WalmartAffiliate }): string | undefined {
  if (kind === 'amazon') {
    const t = v.amazonTag?.trim() ?? '';
    return t && !amazonTagFrom(t) ? 'The Amazon tracking id has only letters, digits, - and _ (like yourname-20).' : undefined;
  }
  const w = v.walmart ?? {};
  const parts = [w.publisherId, w.adId, w.campaignId].map((p) => p?.trim() ?? '');
  if (parts.every((p) => !p)) return undefined;
  return walmartAffiliateFrom({ publisherId: parts[0], adId: parts[1], campaignId: parts[2] })
    ? undefined
    : 'Walmart needs all three ids (publisher, ad and campaign), each letters, digits, - or _.';
}
