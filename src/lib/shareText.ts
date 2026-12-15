// Share plain text from any screen. Phones open the share sheet. Browsers use the Web Share
// API where they have it (most phones), and otherwise copy the text so it can be pasted
// (most desktop browsers). Never throws.

import { Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';

/** "shared": the share sheet opened (closing it counts); "copied": copied instead; "failed": neither worked. */
export type ShareOutcome = 'shared' | 'copied' | 'failed';

export async function shareOrCopy(message: string, title = 'FridgeChef'): Promise<ShareOutcome> {
  if (Platform.OS !== 'web') {
    try {
      await Share.share({ message });
      return 'shared';
    } catch {
      return copy(message);
    }
  }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const data: ShareData = { title, text: message };
  if (nav?.share && (!nav.canShare || nav.canShare(data))) {
    try {
      await nav.share(data);
      return 'shared';
    } catch (e) {
      // Closing the share sheet isn't an error.
      if (e instanceof Error && e.name === 'AbortError') return 'shared';
    }
  }
  return copy(message);
}

async function copy(message: string): Promise<ShareOutcome> {
  const ok = await Clipboard.setStringAsync(message).catch(() => false);
  return ok ? 'copied' : 'failed';
}
