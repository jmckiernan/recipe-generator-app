// "Invite a friend" card on My Plan: your link, Share and Copy, and how many
// friends joined. Hidden until invites are switched on (migration 0012).

import { useState } from 'react';
import { Platform, Share, Text } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { type InviteInfo, inviteCountsLine, inviteMessage, inviteUrl } from '../domain/referral';
import { shareOrigin } from '../lib/shareRecipe';
import { Button, useColors, Card, H2, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function InviteFriendCard({ info }: { info: InviteInfo }) {
  const { t } = useT();
  const C = useColors();
  const url = inviteUrl(shareOrigin(), info.code);
  const message = inviteMessage(url, info.bonusDays);
  const [note, setNote] = useState<string>();

  async function share() {
    setNote(undefined);
    if (Platform.OS !== 'web') {
      await Share.share(Platform.OS === 'ios' ? { message: inviteMessage('', info.bonusDays).replace(/:\s*$/, '.'), url } : { message });
      return;
    }
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const data: ShareData = { title: 'FridgeChef', text: message.replace(url, '').replace(/:\s*$/, '.'), url };
    if (nav?.share && (!nav.canShare || nav.canShare(data))) {
      try {
        await nav.share(data);
        return;
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return;
      }
    }
    await copy();
  }

  async function copy() {
    const ok = await Clipboard.setStringAsync(url).catch(() => false);
    setNote(ok ? t('account.inviteCard.copied') : t('account.inviteCard.copyThis', { url }));
  }

  return (
    <Card>
      <H2>{t('account.inviteCard.title')}</H2>
      <Muted>{t('account.inviteCard.hint')}</Muted>
      <Text selectable style={{ color: C.text, fontSize: 15 }} numberOfLines={1} accessibilityLabel={t('account.inviteCard.linkA11y', { url })}>
        {url}
      </Text>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={t('common.share')} onPress={() => void share()} />
        <Button label={t('account.inviteCard.copyLink')} kind
="secondary" onPress={() => void copy()} />
      </Row>
      {note && <Text style={{ color: C.primary, fontSize: 14 }}>{note}</Text>}
      <Muted>{inviteCountsLine(info.joined, info.rewarded)}</Muted>
    </Card>
  );
}
