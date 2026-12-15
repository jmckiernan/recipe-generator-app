// Screens that list recipes wait for the saved data, as Tonight does. Until it's read, the
// allergies of whoever you're cooking for aren't known yet, and a list drawn then would
// show food with them for a moment (or keep showing it, if the read never finished).

import { ActivityIndicator } from 'react-native';
import { useAppData } from '../state';
import { useColors } from './useTheme';
import { useT } from '../i18n/LanguageProvider';

export function WhenReady({ children }: { children: React.ReactNode }) {
  const { ready } = useAppData();
  const C = useColors();
  const { t } = useT();
  if (!ready) return <ActivityIndicator style={{ marginTop: 40 }} color={C.primary} accessibilityLabel={t('common.loading')} />;
  return <>{children}</>;
}
