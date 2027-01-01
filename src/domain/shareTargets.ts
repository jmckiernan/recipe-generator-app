// Where Already Dinner's own share menu (src/components/ShareMenu.tsx) can send something:
// a text message, WhatsApp, email, and, for a link, Facebook, Pinterest and X.
//
// Each one is a plain link the phone or browser opens (sms:, mailto:, or the site's
// own share page), so nothing goes through our servers and no extra app code is
// needed. The menu also has Copy and, where the device has one, the system share
// sheet under "More".
//
// Pure functions, so they run in tests.

export type ShareTargetId = 'messages' | 'whatsapp' | 'email' | 'facebook' | 'pinterest' | 'x';
export type SocialTargetId = Extract<ShareTargetId, 'facebook' | 'pinterest' | 'x'>;

/** Every social site, in menu order. Pinterest suits recipes; an invite skips it. */
export const ALL_SOCIAL: readonly SocialTargetId[] = ['facebook', 'pinterest', 'x'];

export interface ShareSubject {
  /** The email subject, and Pinterest's description. */
  title: string;
  /** The whole message for a text, WhatsApp or email. Ends with the link when there is one. */
  text: string;
  /** The link, when there is one. Only links go to social sites. */
  url?: string;
  /** The short line posted beside the link on X. Defaults to the title. */
  lead?: string;
}

export interface ShareTarget {
  id: ShareTargetId;
  href: string;
}

const enc = encodeURIComponent;

/** Only real web links go out to social sites. */
export function isWebLink(url: string | undefined): url is string {
  return !!url && /^https?:\/\/[^\s]+$/i.test(url);
}

/**
 * Whether a text-message link does anything here. Phones always have Messages; on a
 * computer only a Mac opens sms: links (in Messages). Windows and Linux would show an
 * error or an empty "pick an app" box, so the menu leaves it out there.
 */
export function canTextFrom(os: string, userAgent = ''): boolean {
  if (os === 'ios' || os === 'android') return true;
  if (os !== 'web') return false;
  return /iPhone|iPad|iPod|Android|Macintosh/i.test(userAgent);
}

/** The menu's targets for this subject, in order. Social sites only appear for a link. */
export function shareTargets(
  s: ShareSubject,
  opts: { social?: readonly SocialTargetId[]; texting?: boolean } = {},
): ShareTarget[] {
  const out: ShareTarget[] = [];
  // "sms:?&body=" is the form both iOS and Android read (iOS ignores "sms:?body=").
  if (opts.texting !== false) out.push({ id: 'messages', href: `sms:?&body=${enc(s.text)}` });
  out.push({ id: 'whatsapp', href: `https://wa.me/?text=${enc(s.text)}` });
  // Mail apps want CRLF line breaks in mailto bodies.
  out.push({ id: 'email', href: `mailto:?subject=${enc(s.title)}&body=${enc(s.text.replace(/\r?\n/g, '\r\n'))}` });
  if (isWebLink(s.url)) {
    const url = s.url;
    for (const id of opts.social ?? ALL_SOCIAL) {
      if (id === 'facebook') out.push({ id, href: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}` });
      if (id === 'pinterest') out.push({ id, href: `https://www.pinterest.com/pin/create/button/?url=${enc(url)}&description=${enc(s.title)}` });
      if (id === 'x') out.push({ id, href: `https://x.com/intent/tweet?text=${enc(s.lead ?? s.title)}&url=${enc(url)}` });
    }
  }
  return out;
}

/** True for links the browser should open in a new tab (web pages), false for sms: and mailto:, which open an app. */
export function opensWebPage(href: string): boolean {
  return /^https?:/i.test(href);
}
