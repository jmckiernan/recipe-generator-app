// An invite link: <site>/i/<code> on the web, fridgechef://i/<code> in the app.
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

export default function InviteScreen() {
  const C = useColors();
  const { household: hh } = useAppData();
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
    <Page title="You're invited" subtitle="FridgeChef tells you what to cook with what's in your fridge" maxWidth={640}>
      {!code ? (
        <Card>
          <H2>This invite link doesn&apos;t look right</H2>
          <Muted>Ask your friend to send it again. You can still use FridgeChef for free.</Muted>
          <Button label="Open FridgeChef" onPress={() => router.replace('/')} />
        </Card>
      ) : (
        <Card>
          <H2>A friend invited you to FridgeChef</H2>
          <Muted>
            Track what&apos;s in your fridge, get dinner ideas that use it up, and plan the week. Sign up with this link and you both get a free week of
            the paid plan.
          </Muted>
          {outcome?.message ? (
            <Text style={{ color: outcome.ok ? C.primary : C.text, fontSize: 15 }}>{outcome.message}</Text>
          ) : userId ? (
            <Muted>Checking your invite…</Muted>
          ) : hh.configured ? (
            <Muted>Your invite is saved on this device. It&apos;s applied as soon as you sign up.</Muted>
          ) : (
            <Muted>Accounts aren&apos;t set up on this copy of the app, so the invite can&apos;t be used here.</Muted>
          )}
          {!userId && hh.configured && <Button label="Sign up free" onPress={() => router.push('/household')} />}
          {userId ? (
            <Button label="See your plan" onPress={() => router.push('/my-plan')} />
          ) : (
            <Button label="Look around first" kind="secondary" onPress={() => router.replace('/')} />
          )}
        </Card>
      )}
    </Page>
  );
}
