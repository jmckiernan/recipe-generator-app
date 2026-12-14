// Yes/no question that works on phones (native alert) and the web (browser dialog).

import { Alert, Platform } from 'react-native';
import { t } from '../i18n';

export function confirm(title: string, message: string, ok = t('common.ok'), destructive = true): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(typeof window === 'undefined' ? true : window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]),
  );
}
