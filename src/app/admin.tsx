// Admin settings for the whole app. Only accounts listed in app_admins see this
// (supabase/migrations/0005_app_settings.sql); the database refuses changes from
// anyone else, so opening this address directly doesn't help a non-admin. The Stats
// section's numbers come from /api/admin/stats, which checks app_admins on the server.

import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getSupabase } from '../sync/supabase';
import { AI_OFFER_RANGE, DEFAULT_APP_SETTINGS, saveAiOfferMin, saveFeatureAccess, supabaseSettingsRemote } from '../sync/appSettings';
import { type Access, DEFAULT_FEATURE_ACCESS, FEATURE_IDS, type FeatureAccess, type FeatureId } from '../domain/features';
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
          <FeatureAccessSetting />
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

/** What each feature is, for the admin (the app shows the names from the locale files). */
const ADMIN_FEATURES: Record<FeatureId, { name: string; what: string }> = {
  ai_high_protein: {
    name: 'AI high-protein version',
    what: 'On a recipe: the AI rewrites it to reach the protein bar (30 g a serving, 25 g at breakfast) and saves it to My recipes.',
  },
  ai_ideas: { name: 'AI recipe ideas', what: 'Fresh AI ideas on Tonight (the offer, and "Ask for something specific") and on Cook with these.' },
  ai_recipe: { name: 'AI-written recipes', what: 'Add a recipe → "Write the full recipe with AI", and the same button on your own ideas.' },
  receipt_scan: { name: 'Receipt scanning', what: 'Scan a grocery receipt photo into My Food.' },
  food_photo: { name: 'Food photos', what: 'Take a photo of your fridge or pantry shelf; the AI lists the foods.' },
  item_reader: { name: 'AI item reader', what: 'Import a list → "Let AI try" on the lines it couldn\'t read.' },
  site_search: { name: 'Recipe site search', what: 'Import → "Find on your sites" (searches the recipe sites you picked).' },
  video_recipe: { name: 'Recipes from videos', what: 'Importing a YouTube or Instagram video: the AI writes the recipe out of its caption or transcript.' },
  youtube_search: { name: 'YouTube search', what: 'Videos → searching YouTube in the app (the latest from your creators stays free).' },
};

function FeatureAccessSetting() {
  const C = useColors();
  const db = useSQLiteContext();
  const { appSettings, refresh } = useAppData();
  const saved = appSettings.featureAccess;
  const [value, setValue] = useState<FeatureAccess>(saved);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string }>();
  const same = FEATURE_IDS.every((id) => value[id] === saved[id]);
  const isDefault = FEATURE_IDS.every((id) => value[id] === DEFAULT_FEATURE_ACCESS[id]);
  const set = (id: FeatureId, access: Access) => {
    setNote(undefined);
    setValue((v) => ({ ...v, [id]: access }));
  };

  async function save() {
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    setNote(undefined);
    try {
      await saveFeatureAccess(db, supabaseSettingsRemote(sb), value);
      await refresh();
      setNote({ ok: true, text: 'Saved. The server uses it within a minute; phones show the new locks within about 30 minutes.' });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <H2>Free and paid features</H2>
      <Muted>
        Paid features show a lock in the app for people on the free plan, and the server refuses them with &quot;This is part of the paid plan&quot;
        (no AI request is used). The paid plan, a free trial and a free week from an invite all count as paid. Daily limits still apply to both
        plans (Your plan). Only the hosted app has plans: with the local server, nothing is locked.
      </Muted>
      {FEATURE_IDS.map((id, i) => (
        <View key={id} style={{ gap: 4, paddingTop: 10, borderTopWidth: i ? 1 : 0, borderColor: C.border }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600', flexShrink: 1 }}>{ADMIN_FEATURES[id].name}</Text>
            <Row>
              <Chip label="Free" active={value[id] === 'free'} onPress={() => set(id, 'free')} />
              <Chip label="Paid" active={value[id] === 'paid'} onPress={() => set(id, 'paid')} />
            </Row>
          </Row>
          <Muted>{ADMIN_FEATURES[id].what}</Muted>
        </View>
      ))}
      <Row>
        <Button label={busy ? 'Saving…' : 'Save for everyone'} onPress={save} disabled={busy || same} />
        {!isDefault && <Button label="Back to the defaults" kind="secondary" onPress={() => setValue({ ...DEFAULT_FEATURE_ACCESS })} disabled={busy} />}
      </Row>
      <Muted>Default: everything free except the AI high-protein version.</Muted>
      {note && <Text style={{ color: note.ok ? C.primary : C.danger }}>{note.text}</Text>}
    </Card>
  );
}
