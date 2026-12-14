// "Invite a friend" card on My Plan: your link, Share and Copy, and how many
// friends joined. Hidden until invites are switched on (migration 0012).

import { useState } from 'react';
import { Platform, Share, Text } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { type InviteInfo, inviteCountsLine, inviteMessage, inviteUrl } from '../domain/referral';
import { shareOrigin } from '../lib/shareRecipe';
import { Button, useColors, Card, H2, Muted, Row } from './ui';

export function InviteFriendCard({ info }: { info: InviteInfo }) {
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
    setNote(ok ? 'Link copied. Paste it into a message.' : `Copy this link: ${url}`);
  }

  return (
    <Card>
      <H2>Invite a friend</H2>
      <Muted>When a friend signs up with your link, you both get a free week of the paid plan.</Muted>
      <Text selectable style={{ color: C.text, fontSize: 15 }} numberOfLines={1} accessibilityLabel={`Your invite link: ${url}`}>
        {url}
      </Text>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Share" onPress={() => void share()} />
        <Button label="Copy link" kind="secondary" onPress={() => void copy()} />
      </Row>
      {note && <Text style={{ color: C.primary, fontSize: 14 }}>{note}</Text>}
      <Muted>{inviteCountsLine(info.joined, info.rewarded)}</Muted>
    </Card>
  );
}
