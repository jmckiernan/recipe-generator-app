// Admin settings for the whole app. Only accounts listed in app_admins see this
// (supabase/migrations/0005_app_settings.sql); the database refuses changes from
// anyone else, so opening this address directly doesn't help a non-admin. The Stats
// section's numbers come from /api/admin/stats, which checks app_admins on the server.

import { useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getSupabase } from '../sync/supabase';
import { AI_OFFER_RANGE, DEFAULT_APP_SETTINGS, saveAiOfferMin, supabaseSettingsRemote } from '../sync/appSettings';
import { useIsAdmin } from '../sync/useIsAdmin';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../components/ui';
import { LinkCard, Page } from '../components/layout';
import { FeatureGuide } from '../components/FeatureGuide';
import { AdminStatsSection } from '../components/AdminStats';

export default function AdminScreen() {
  const C = useColors();
  const { household } = useAppData();
  const admin = useIsAdmin();

  return (
    <Page title="Admin" maxWidth={820}>
      {!household.session ? (
        <LinkCard href="/household" title="Sign in first" body="Sign in with your admin account under Household." />
      ) : admin === undefined ? (
        <ActivityIndicator color={C.primary} />
      ) : !admin ? (
        <Card>
          <H2>Not available</H2>
          <Muted>This page is only for the app&apos;s admin.</Muted>
          <Muted>
            Signed in as {household.email ?? 'this account'}. If you run FridgeChef, add this account to app_admins in the Supabase SQL Editor
            (README, &quot;Admin&quot;), then come back here.
          </Muted>
        </Card>
      ) : (
        <>
          <AdminStatsSection />
          <AiOfferSetting />
          <FeatureGuide />
        </>
      )}
    </Page>
  );
}

function AiOfferSetting() {
  const C = useColors();
  const db = useSQLiteContext();
  const { appSettings, refresh } = useAppData();
  const saved = appSettings.aiOfferMinGoodMatches;
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string }>();

  async function save() {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setNote(undefined);
    try {
      await saveAiOfferMin(db, supabaseSettingsRemote(sb), value);
      await refresh();
      setNote({ ok: true, text: 'Saved. Other phones pick it up within about 30 minutes.' });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  const step = (d: number) => setValue((v) => Math.min(AI_OFFER_RANGE.max, Math.max(AI_OFFER_RANGE.min, v + d)));

  return (
    <Card>
      <H2>When to offer AI ideas</H2>
      <Muted>
        Tonight suggests recipes from the recipe bank first. When fewer of them than this are good matches for someone&apos;s food (they use two of
        their foods, or something about to expire), Tonight offers fresh AI ideas. Higher means more AI calls; 0 never offers. Default{' '}
        {DEFAULT_APP_SETTINGS.aiOfferMinGoodMatches}.
      </Muted>
      <Row style={{ alignItems: 'center' }}>
        <Chip label="−" onPress={() => step(-1)} />
        <Text style={{ fontSize: 28, fontWeight: '700', color: C.text, minWidth: 44, textAlign: 'center' }} accessibilityLabel={`${value} good matches`}>
          {value}
        </Text>
        <Chip label="+" onPress={() => step(1)} />
        <Muted>good matches</Muted>
      </Row>
      <Button label={busy ? 'Saving…' : 'Save for everyone'} onPress={save} disabled={busy || value === saved} />
      {note && <Text style={{ color: note.ok ? C.primary : C.danger }}>{note.text}</Text>}
    </Card>
  );
}
