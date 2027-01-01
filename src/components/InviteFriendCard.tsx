// "Invite a friend" card on My Plan: your link, Share (Already Dinner's share menu) and
// Copy, and how many friends joined. Hidden until invites are switched on (migration 0012).

import { useState } from 'react';
import { Text } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { type InviteInfo, inviteCountsLine, inviteMessage, inviteUrl } from '../domain/referral';
import { shareOrigin } from '../lib/shareRecipe';
import { Button, useColors, Card, H2, Muted, Row } from './ui';
import { ShareMenu } from './ShareMenu';
import { useT } from '../i18n/LanguageProvider';

export function InviteFriendCard({ info }: { info: InviteInfo }) {
  const { t } = useT();
  const C = useColors();
  const url = inviteUrl(shareOrigin(), info.code);
  const message = inviteMessage(url, info.bonusDays);
  const [note, setNote] = useState<string>();
  const [shareOpen, setShareOpen] = useState(false);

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
        <Button
          label={t('common.share')}
          onPress={() => {
            setNote(undefined);
            setShareOpen(true);
          }}
        />
        <Button label={t('account.inviteCard.copyLink')} kind
="secondary" onPress={() => void copy()} />
      </Row>
      {note && <Text style={{ color: C.primary, fontSize: 14 }}>{note}</Text>}
      <Muted>{inviteCountsLine(info.joined, info.rewarded)}</Muted>
      <ShareMenu
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        heading={t('account.inviteCard.title')}
        subject={{
          title: t('account.invitePage.invited'),
          text: message,
          url,
          lead: inviteMessage('', info.bonusDays).replace(/:\s*$/, '.'),
        }}
        social={['facebook', 'x']}
      />
    </Card>
  );
}
