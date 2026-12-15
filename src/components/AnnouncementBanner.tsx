// The admin's announcement (Admin → Content), at the top of the main tabs: news, a
// sale, planned maintenance. Words in the app's language (Spanish falls back to
// English). Closing it hides it on this phone until the admin writes something new
// (a new id). Open apps pick up the change within seconds (src/sync/appSettingsLive.ts);
// others when they next open or come back to the front.

import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { type Href, router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getSetting, setSetting } from '../sync/bank';
import { type Announcement, announcementLive, announcementText } from '../domain/content';
import { useColors } from './ui';
import { useT } from '../i18n/LanguageProvider';

const DISMISSED_KEY = 'announcement_dismissed';

export function AnnouncementBanner() {
  const { t, lang } = useT();
  const db = useSQLiteContext();
  const a = useAppData().appSettings.announcement;
  // undefined while reading which one was closed; null when none was.
  const [dismissed, setDismissed] = useState<string | null>();
  // Taken when the screen opens (reading the clock while drawing would differ between draws).
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let live = true;
    getSetting(db, DISMISSED_KEY)
      .then((v) => live && setDismissed(v ?? null))
      .catch(() => live && setDismissed(null));
    return () => {
      live = false;
    };
  }, [db]);

  if (dismissed === undefined || !announcementLive(a, now) || (a.dismissable && dismissed === a.id)) return null;

  const { message, linkLabel } = announcementText(a, lang);

  function open() {
    if (a.linkUrl.startsWith('/')) router.push(a.linkUrl as Href);
    else Linking.openURL(a.linkUrl).catch(() => undefined);
  }

  async function close() {
    setDismissed(a.id);
    await setSetting(db, DISMISSED_KEY, a.id).catch(() => undefined);
  }

  return (
    <AnnouncementView
      tone={a.tone}
      message={message}
      linkLabel={a.linkUrl ? linkLabel || t('common.learnMore') : ''}
      onLink={open}
      onClose={a.dismissable ? close : undefined}
      closeLabel={t('common.close')}
    />
  );
}

/** How the banner looks; Admin → Content shows it as a preview. */
export function AnnouncementView({
  tone,
  message,
  linkLabel,
  onLink,
  onClose,
  closeLabel,
}: {
  tone: Announcement['tone'];
  message: string;
  /** Empty = no link. */
  linkLabel: string;
  onLink?: () => void;
  onClose?: () => void;
  closeLabel: string;
}) {
  const C = useColors();
  const warn = tone === 'warning';
  const fg = warn ? C.warn : C.primary;
  return (
    <View
      accessibilityRole="alert"
      testID="announcement"
      style={{
        backgroundColor: warn ? C.warnSoft : C.primarySoft,
        borderColor: fg,
        borderWidth: 1,
        borderRadius: 12,
        padding: 12,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
      }}
    >
      <Text style={{ color: fg, fontSize: 16 }}>{warn ? '⚠' : 'ℹ'}</Text>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={{ color: C.text, fontSize: 15 }}>{message}</Text>
        {linkLabel ? (
          <Pressable onPress={onLink} accessibilityRole="link" hitSlop={6}>
            <Text style={{ color: fg, fontSize: 15, fontWeight: '600' }}>{linkLabel} ›</Text>
          </Pressable>
        ) : null}
      </View>
      {onClose ? (
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} hitSlop={10}>
          <Text style={{ color: C.muted, fontSize: 18 }}>✕</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
