// The phone's or browser's own share sheet, behind "More" in Already Dinner's share menu
// (components/ShareMenu). Phones: React Native's Share. Web: the Web Share API, which
// only some browsers have (Safari, most phone browsers), so the menu hides "More" without it.

import { Platform, Share } from 'react-native';
import type { ShareSubject } from '../domain/shareTargets';

/** True when there's a system share sheet to open here. */
export function hasSystemShare(): boolean {
  if (Platform.OS !== 'web') return true;
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** "shared": something was picked; "closed": closed without picking; "failed": it couldn't open. */
export type SystemShareOutcome = 'shared' | 'closed' | 'failed';

export async function systemShare(s: ShareSubject): Promise<SystemShareOutcome> {
  const lead = s.lead ?? s.title;
  if (Platform.OS !== 'web') {
    try {
      // iOS shows `url` as a link preview, so the message leaves it out; Android only reads `message`.
      const r = await Share.share(Platform.OS === 'ios' && s.url ? { title: s.title, message: lead, url: s.url } : { title: s.title, message: s.text });
      return r.action === Share.dismissedAction ? 'closed' : 'shared';
    } catch {
      return 'failed';
    }
  }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const data: ShareData = s.url ? { title: s.title, text: lead, url: s.url } : { title: s.title, text: s.text };
  if (!nav?.share || (nav.canShare && !nav.canShare(data))) return 'failed';
  try {
    await nav.share(data);
    return 'shared';
  } catch (e) {
    // Closing the share sheet isn't an error.
    return e instanceof Error && e.name === 'AbortError' ? 'closed' : 'failed';
  }
}
