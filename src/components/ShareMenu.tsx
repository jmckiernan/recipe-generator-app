// Already Dinner's own share menu, used instead of the phone's or browser's share sheet
// (which on a Mac is a bare list of system apps). It shows what's being shared, a
// Copy button, and a row of places to send it: Messages, WhatsApp, Email, and for a
// link Facebook, Pinterest and X (domain/shareTargets builds those links). "More"
// still opens the system sheet where there is one, for apps not listed here.
// The dialog sits in the middle of the screen, like the app's other dialogs.
// Every Share button in the app opens this menu: recipes, the shopping list, what's in
// the kitchen, the household invite and the invite-a-friend card.

import { useEffect, useRef, useState } from 'react';
import { Image, Linking, Modal, Platform, Pressable, Text, View, type ImageSourcePropType } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { canTextFrom, opensWebPage, shareTargets, type ShareSubject, type ShareTarget, type ShareTargetId, type SocialTargetId } from '../domain/shareTargets';
import type { ShareHow } from '../domain/analytics';
import { hasSystemShare, systemShare } from '../lib/systemShare';
import { useT } from '../i18n/LanguageProvider';
import { REPLAY_PRIVATE } from '../domain/analytics';
import { Row, useColors } from './ui';
import type { PressState } from './layout';

type Tile = ShareTargetId | 'more';

/** Each tile's color (the app's own, so the same in light and dark mode) and white icon. */
const TILES: Record<Tile, { bg: string; icon: ImageSourcePropType }> = {
  messages: { bg: '#34C759', icon: require('../../assets/share/messages.png') },
  whatsapp: { bg: '#25D366', icon: require('../../assets/share/whatsapp.png') },
  email: { bg: '#2F80ED', icon: require('../../assets/share/email.png') },
  facebook: { bg: '#1877F2', icon: require('../../assets/share/facebook.png') },
  pinterest: { bg: '#E60023', icon: require('../../assets/share/pinterest.png') },
  x: { bg: '#000000', icon: require('../../assets/share/x.png') },
  more: { bg: '#8E8E93', icon: require('../../assets/share/more.png') },
};

type Props = {
  open: boolean;
  onClose: () => void;
  /** The dialog's title ("Share recipe"). */
  heading?: string;
  subject: ShareSubject;
  /** Which social sites to offer for a link (all of them by default). */
  social?: readonly SocialTargetId[];
  /** A muted line at the bottom (e.g. why a recipe goes as text). */
  footnote?: string;
  /** Something left the menu: sent to an app or site, the system sheet, or copied. */
  onShared?: (how: ShareHow) => void;
  /** Hide the preview from web session replays (e.g. a household invite code). */
  privatePreview?: boolean;
};

export function ShareMenu(props: Props) {
  return (
    <Modal visible={props.open} transparent animationType="fade" onRequestClose={props.onClose}>
      {/* Mounted only while open, so "Copied" and any problem start fresh each time. */}
      {props.open && <MenuBody {...props} />}
    </Modal>
  );
}

function MenuBody({ onClose, heading, subject, social, footnote, onShared, privatePreview }: Props) {
  const { t } = useT();
  const C = useColors();
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string>();
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const targets = shareTargets(subject, { social, texting: canTextFrom(Platform.OS, userAgent) });
  const more = hasSystemShare();
  const isLink = !!subject.url;
  const label = (id: Tile) => t(`account.shareMenu.${id}`);

  async function copy() {
    setProblem(undefined);
    const ok = await Clipboard.setStringAsync(subject.url ?? subject.text).catch(() => false);
    if (!ok) {
      setProblem(t('account.shareMenu.copyFailed'));
      return;
    }
    onShared?.('copied');
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 2500);
  }

  async function send(target: ShareTarget) {
    setProblem(undefined);
    try {
      if (Platform.OS === 'web') {
        // Web pages open in a new tab; sms: and mailto: hand off to an app without leaving Already Dinner.
        if (opensWebPage(target.href)) window.open(target.href, '_blank', 'noopener,noreferrer');
        else window.location.assign(target.href);
      } else {
        await Linking.openURL(target.href);
      }
    } catch {
      setProblem(t('account.shareMenu.openFailed', { app: label(target.id) }));
      return;
    }
    onShared?.(target.id);
    onClose();
  }

  async function moreOptions() {
    setProblem(undefined);
    // Close first: the system sheet can't open over another dialog. iOS also needs the
    // dialog's fade-out to finish. Browsers must open theirs straight from the tap, so no wait there.
    onClose();
    if (Platform.OS === 'ios') await new Promise((done) => setTimeout(done, 350));
    const outcome = await systemShare(subject);
    if (outcome === 'shared') onShared?.('share_sheet');
  }

  return (
    <Pressable
      style={{ flex: 1, backgroundColor: C.overlay, justifyContent: 'center', alignItems: 'center', padding: 16 }}
      onPress={onClose}
      accessibilityLabel={t('common.close')}
    >
      <Pressable
        // Taps inside the dialog stay in the dialog.
        onPress={() => undefined}
        accessibilityRole="none"
        accessibilityViewIsModal
        testID="share-menu"
        style={{ width: '100%', maxWidth: 440, maxHeight: '92%', backgroundColor: C.card, borderRadius: 18, padding: 16, gap: 14 }}
      >
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <View style={{ flexShrink: 1, gap: 2 }}>
            <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700', color: C.text }}>
              {heading ?? t('account.shareMenu.title')}
            </Text>
            <Text style={{ fontSize: 14, color: C.muted }} numberOfLines={2}>
              {subject.title}
            </Text>
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10}>
            <Text style={{ fontSize: 22, lineHeight: 24, color: C.muted }}>×</Text>
          </Pressable>
        </Row>

        {/* What goes out, with Copy beside it. */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            backgroundColor: C.bg,
            borderColor: C.border,
            borderWidth: 1,
            borderRadius: 12,
            paddingVertical: 8,
            paddingLeft: 12,
            paddingRight: 8,
          }}
        >
          <Text selectable style={{ flex: 1, fontSize: 14, color: C.textSoft }} numberOfLines={isLink ? 1 : 3} testID={privatePreview ? `${REPLAY_PRIVATE}-share-menu-preview` : 'share-menu-preview'}>
            {/* Blank lines would waste the preview's three lines. */}
            {isLink ? subject.url!.replace(/^https?:\/\//, '') : subject.text.replace(/\n{2,}/g, '\n')}
          </Text>
          <Pressable
            onPress={() => void copy()}
            accessibilityRole="button"
            accessibilityLabel={isLink ? t('account.shareMenu.copyLink') : t('account.shareMenu.copyText')}
            testID="share-copy"
            style={({ pressed, hovered }: PressState) => ({
              backgroundColor: copied ? C.primarySoft : C.primary,
              borderRadius: 999,
              paddingHorizontal: 14,
              paddingVertical: 8,
              opacity: pressed ? 0.8 : hovered ? 0.92 : 1,
            })}
          >
            <Text style={{ color: copied ? C.primary : C.onPrimary, fontWeight: '600', fontSize: 14 }}>
              {copied ? `✓ ${t('account.shareMenu.copied')}` : isLink ? t('account.shareMenu.copyLink') : t('account.shareMenu.copyText')}
            </Text>
          </Pressable>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 }}>
          {targets.map((target) => (
            <TileButton key={target.id} tile={target.id} label={label(target.id)} onPress={() => void send(target)} />
          ))}
          {more && <TileButton tile="more" label={label('more')} a11y={t('account.shareMenu.moreA11y')} onPress={() => void moreOptions()} />}
        </View>

        {problem && <Text style={{ color: C.danger, fontSize: 14 }}>{problem}</Text>}
        {footnote && <Text style={{ color: C.muted, fontSize: 13 }}>{footnote}</Text>}
      </Pressable>
    </Pressable>
  );
}

function TileButton({ tile, label, a11y, onPress }: { tile: Tile; label: string; a11y?: string; onPress: () => void }) {
  const { t } = useT();
  const C = useColors();
  const { bg, icon } = TILES[tile];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? t('account.shareMenu.targetA11y', { app: label })}
      testID={`share-${tile}`}
      style={({ pressed, hovered }: PressState) => ({ width: '25%', alignItems: 'center', gap: 6, opacity: pressed ? 0.7 : hovered ? 0.85 : 1 })}
    >
      <View
        style={{
          width: 52,
          height: 52,
          borderRadius: 26,
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
          // X's black tile needs an edge on a dark card.
          borderWidth: tile === 'x' ? 1 : 0,
          borderColor: C.border,
        }}
      >
        <Image source={icon} style={{ width: 26, height: 26 }} accessibilityIgnoresInvertColors />
      </View>
      <Text style={{ fontSize: 12, color: C.text }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}
