// An invite link: <site>/i/<code> on the web, alreadydinner://i/<code> in the app.
// Saves the code on this device; it's applied on the server after the friend
// signs up (or, if they're already signed in on a new account, right away).

import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAppData } from '../../state';
import { normalizeInviteCode, type RedeemOutcome } from '../../domain/referral';
import { redeemPendingInvite, savePendingInvite } from '../../sync/referral';
import { Button, useColors, Card, H2, Muted } from '../../components/ui';
import { Page } from '../../components/layout';
import { useT } from '../../i18n/LanguageProvider';

export default function InviteScreen() {
  const C = useColors();
  const { household: hh } = useAppData();
  const { t } = useT();
  const { code: raw } = useLocalSearchParams<{ code?: string }>();
  const code = normalizeInviteCode(raw);
  const userId = hh.session?.user.id;
  const [saved, setSaved] = useState(false);
  const [outcome, setOutcome] = useState<RedeemOutcome>();

  useEffect(() => {
    if (!code) return;
    let live = true;
    savePendingInvite(code).then(() => live && setSaved(true));
    return () => {
      live = false;
    };
  }, [code]);

  // Already signed in: try it now (the server only accepts new accounts).
  useEffect(() => {
    if (!saved || !userId) return;
    let live = true;
    redeemPendingInvite().then((o) => live && o && setOutcome(o));
    return () => {
      live = false;
    };
  }, [saved, userId]);

  return (
    <Page title={t('account.invitePage.title')} subtitle={t('account.invitePage.subtitle')} maxWidth={640}>
      {!code ? (
        <Card>
          <H2>{t('account.invitePage.badTitle')}</H2>
          <Muted>{t('account.invitePage.badHint')}</Muted>
          <Button label={t('account.invitePage.open')} onPress={() => router.replace('/')} />
        </Card>
      ) : (
        <Card>
          <H2>{t('account.invitePage.invited')}</H2>
          <Muted>{t('account.invitePage.pitch')}</Muted>
          {outcome?.message ? (
            <Text style={{ color: outcome.ok ? C.primary : C.text, fontSize: 15 }}>{outcome.message}</Text>
          ) : userId ? (
            <Muted>{t('account.invitePage.checking')}</Muted>
          ) : hh.configured ? (
            <Muted>{t('account.invitePage.saved')}</Muted>
          ) : (
            <Muted>{t('account.invitePage.noAccounts')}</Muted>
          )}
          {!userId && hh.configured && <Button label={t('account.invitePage.signUp')} onPress={() => router.push('/household')} />}
          {userId ? (
            <Button label={t('account.invitePage.seePlan')} onPress={() => router.push('/my-plan')} />
          ) : (
            <Button label={t('account.invitePage.lookAround')} kind
="secondary" onPress={() => router.replace('/')} />
          )}
        </Card>
      )}
    </Page>
  );
}
