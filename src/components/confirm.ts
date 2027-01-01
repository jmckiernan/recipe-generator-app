// Yes/no question. Phones show the system alert (which looks right there). The web shows
// Already Dinner's own dialog (components/ConfirmHost), never the browser's "site says" box.

import { Alert, Platform } from 'react-native';
import { t } from '../i18n';

export type ConfirmRequest = {
  title: string;
  message: string;
  ok: string;
  destructive: boolean;
  resolve: (yes: boolean) => void;
};

type Listener = (r: ConfirmRequest) => void;
let listener: Listener | undefined;

/** ConfirmHost registers here while it's mounted; returns the unregister function. */
export function onConfirmRequest(l: Listener): () => void {
  listener = l;
  return () => {
    if (listener === l) listener = undefined;
  };
}

export function confirm(title: string, message: string, ok = t('common.ok'), destructive = true): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return Promise.resolve(true);
    const host = listener;
    // The dialog lives in the root layout, so it's always there; the browser's box is only a fallback.
    if (!host) return Promise.resolve(window.confirm(`${title}\n\n${message}`));
    return new Promise((resolve) => host({ title, message, ok, destructive, resolve }));
  }
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]),
  );
}
