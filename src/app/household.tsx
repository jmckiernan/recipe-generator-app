// Household sharing: sign in with an emailed code, then create or join a household.
// Each person chooses what they share: food, the shopping list, saved recipes,
// food history, and the Want to cook list (bookmarks).

import { useState } from 'react';
import { ActivityIndicator, Platform, Share, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { isValidInviteCode, portionLabel } from '../domain/household';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Page } from '../components/layout';
import { confirm } from '../components/confirm';
import { ShareChoices } from '../components/ShareChoices';
import { HouseholdPeople } from '../components/HouseholdPeople';
import { useT } from '../i18n/LanguageProvider';
import { localeTag } from '../i18n';

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

export default function HouseholdScreen() {
  const { household: hh } = useAppData();
  const { t } = useT();

  return (
    <Page title={t('account.household.title')} maxWidth={820}>
      <Muted>{t('account.household.intro')}</Muted>
      {!hh.configured ? <NotConfigured /> : !hh.session ? <SignIn /> : !hh.household ? <CreateOrJoin /> : <InHousehold />}
      <HouseholdPeople />
    </Page>
  );
}

function NotConfigured() {
  const { t } = useT();
  return (
    <Card>
      <H2>{t('account.household.notSetUp')}</H2>
      <Muted>{t('account.household.notSetUpBody')}</Muted>
    </Card>
  );
}

/** Supabase puts errors in the address (?error_description=… or #error_description=…). */
function linkError(loc: Location): string | undefined {
  const params = new URLSearchParams(loc.search || loc.hash.replace(/^#/, ''));
  const msg = params.get('error_description');
  return msg ? msg.replace(/\+/g, ' ') : undefined;
}

function SignIn() {
  const C = useColors();
  const { household: hh } = useAppData();
  const { t } = useT();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  // If Google or an email link sent us back with an error, show it.
  const returnedError = Platform.OS === 'web' && typeof window !== 'undefined' ? linkError(window.location) : undefined;

  return (
    <Card>
      <H2>{t('account.household.signIn')}</H2>
      {returnedError && <Text style={{ color: C.danger }}>{t('account.household.signInFailed', { error: returnedError })}</Text>}
      {Platform.OS === 'web' && !sent && (
        <>
          <Button label={busy ? t('account.household.openingGoogle') : t('account.household.continueGoogle')} disabled={busy} onPress={() => run(hh.signInWithGoogle)} />
          <Muted>{t('account.household.orEmail')}</Muted>
        </>
      )}
      {!sent ? (
        <>
          <Muted>{t('account.household.emailHint')}</Muted>
          <Input
            value={email}
            onChangeText={setEmail}
            placeholder={t('account.household.emailPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
          />
          <Button
            label={busy ? t('account.household.sending') : t('account.household.emailMeCode')}
            disabled={busy || !emailOk}
            onPress={() =>
              run(async () => {
                await hh.sendCode(email);
                setSent(true);
              })
            }
          />
        </>
      ) : (
        <>
          <Muted>{t('account.household.checkEmail', { email: email.trim() })}</Muted>
          <Input
            value={code}
            onChangeText={setCode}
            placeholder="123456"
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={8}
          />
          <Button
            label={busy ? t('account.household.checking') : t('account.household.signIn')}
            disabled={busy || code.replace(/\D/g, '').length < 6}
            onPress={() => run(() => hh.verifyCode(email, code))}
          />
          <Row>
            <Chip label={t('account.household.differentEmail')} onPress={() => setSent(false)} />
            <Chip label={t('account.household.sendAgain')} onPress={() => run(() => hh.sendCode(email))} />
          </Row>
        </>
      )}
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
    </Card>
  );
}

function CreateOrJoin() {
  const C = useColors();
  const db = useSQLiteContext();
  const { household: hh, profile, refresh } = useAppData();
  const { t } = useT();
  const [name, setName] = useState(profile.displayName || (hh.email?.split('@')[0] ?? ''));
  const [houseName, setHouseName] = useState('');
  const [code, setCode] = useState('');
  const { busy, error, run } = useAction();

  async function rememberName() {
    const p = await getProfile(db);
    await saveProfile(db, { ...p, displayName: name.trim() });
  }

  return (
    <>
      <Card>
        <H2>{t('account.household.yourName')}</H2>
        <Muted>{t('account.household.yourNameHint')}</Muted>
        <Input value={name} onChangeText={setName} placeholder={t('account.household.namePlaceholder')} maxLength={40} />
      </Card>
      <Card>
        <H2>{t('account.household.joinTitle')}</H2>
        <Muted>{t('account.household.joinHint')}</Muted>
        {/* i18n-ignore: a sample invite code */}
        <Input value={code} onChangeText={setCode} placeholder="K7Q2MX" autoCapitalize="characters" autoCorrect={false} maxLength={9} />
        <Button
          label={busy ? t('account.household.joining') : t('account.household.join')}
          disabled={busy || !isValidInviteCode(code) || !name.trim()}
          onPress={() =>
            run(async () => {
              await rememberName();
              await hh.joinHousehold(code, name.trim());
              await refresh();
            })
          }
        />
      </Card>
      <Card>
        <H2>{t('account.household.startNew')}</H2>
        <Input value={houseName} onChangeText={setHouseName} placeholder={t('account.household.housePlaceholder')} maxLength={60} />
        <Button
          label={busy ? t('account.household.creating') : t('account.household.create')}
          kind="secondary"
          disabled={busy || !name.trim()}
          onPress={() =>
            run(async () => {
              await rememberName();
              await hh.createHousehold(houseName.trim() || t('account.household.defaultName'), name.trim());
              await refresh();
            })
          }
        />
        <Muted>{t('account.household.createHint')}</Muted>
      </Card>
      <ShareChoices />
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      <Chip label={t('account.household.signOut', { email: hh.email ?? '' })} onPress={() => hh.signOut()} />
    </>
  );
}

function InHousehold() {
  const C = useColors();
  const { household: hh } = useAppData();
  const { t } = useT();
  const { busy, error, run } = useAction();
  const [note, setNote] = useState<string>();
  const h = hh.household!;
  const code = `${h.inviteCode.slice(0, 3)}-${h.inviteCode.slice(3)}`;

  // Ask first on every platform: the last one out deletes the household and what it shares.
  const leave = async () => {
    if (busy) return;
    const last = hh.members.length <= 1;
    const ok = await confirm(
      t('account.household.leaveTitle', { name: h.name }),
      t(last ? 'account.household.leaveLastBody' : 'account.household.leaveBody'),
      t('account.household.leave'),
    );
    if (ok) await run(hh.leaveHousehold);
  };

  // Phones open the share sheet. Browsers use the Web Share API where there is one,
  // and otherwise copy the invite.
  const shareInvite = async () => {
    setNote(undefined);
    const message = t('account.household.inviteMessage', { code });
    if (Platform.OS !== 'web') {
      await Share.share({ message }).catch(() => undefined);
      return;
    }
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const data: ShareData = { title: 'FridgeChef', text: message };
    if (nav?.share && (!nav.canShare || nav.canShare(data))) {
      try {
        await nav.share(data);
        return;
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return;
      }
    }
    const copied = await Clipboard.setStringAsync(message).catch(() => false);
    setNote(t(copied ? 'account.household.inviteCopied' : 'account.household.inviteCopyFailed'));
  };

  return (
    <>
      <Card>
        <H2>{h.name}</H2>
        <Muted>{t('account.household.inviteCode')}</Muted>
        <Text style={{ fontSize: 32, fontWeight: '700', letterSpacing: 4, color: C.text }}>{code}</Text>
        <Button label={t('account.household.shareInvite')} onPress={() => void shareInvite()} />
        {note && <Text style={{ color: C.primary, fontSize: 14 }}>{note}</Text>}
      </Card>

      <Card>
        <H2>{t('account.household.membersTitle', { count: hh.members.length })}</H2>
        {hh.members.map((m) => (
          <View key={m.userId} style={{ paddingVertical: 4 }}>
            <Text style={{ fontSize: 16, color: C.text }}>
              {m.displayName || t('account.household.someone')}
              {m.userId === hh.myUserId ? ` ${t('account.household.youMark')}` : ''}
            </Text>
            <Muted>
              {m.allergies.length ? t('account.people.allergiesList', { list: m.allergies.join(', ') }) : t('account.people.noAllergies')}
              {m.dislikes?.length ? ` · ${t('account.people.dislikesList', { list: m.dislikes.join(', ') })}` : ''}
              {m.portion && m.portion !== 'adult' ? ` · ${t('account.household.portionOf', { portion: portionLabel(m.portion) })}` : ''}
              {m.mild ? ` · ${t('account.people.prefersMildLower')}` : ''}
            </Muted>
          </View>
        ))}
        <Muted>{t('account.household.membersHint')}</Muted>
      </Card>

      <ShareChoices />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Muted>
            {hh.sync.state === 'syncing'
              ? t('account.household.syncing')
              : hh.sync.state === 'error'
                ? t('account.household.syncOffline', { error: String(hh.sync.error) })
                : hh.sync.lastSyncedAt
                  ? t('account.household.syncedAt', { time: hh.sync.lastSyncedAt.toLocaleTimeString(localeTag(), { hour: 'numeric', minute: '2-digit' }) })
                  : t('account.household.notSynced')}
          </Muted>
          {hh.sync.state === 'syncing' ? <ActivityIndicator color={C.primary} /> : <Chip label={t('account.household.syncNow')} onPress={() => hh.syncNow()} />}
        </Row>
      </Card>

      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      <Row>
        <Chip label={busy ? t('account.household.leaving') : t('account.household.leaveHousehold')} onPress={() => void leave()} />
        <Chip label={t('account.household.signOut', { email: hh.email ?? '' })} onPress={() => hh.signOut()} />

      </Row>
    </>
  );
}
