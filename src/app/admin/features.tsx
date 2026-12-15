// Admin → Features: for each costly feature, whether it's on, open to testers only or
// off (app_settings feature_switches), and whether it needs the paid plan
// (paid_features); and who the testers are. The server reads both within a minute and
// refuses the feature; open apps show the new locks within seconds (Realtime, 0019).
// Also how "Find on your sites" searches: Claude's web search (the default) or the paid
// Brave Search API (app_settings site_search_engine; server/siteSearch.ts).

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../../db/context';
import { useAppData } from '../../state';
import { getSupabase } from '../../sync/supabase';
import { saveFeatureAccess, saveFeatureSwitches, saveSiteSearchEngine, supabaseSettingsRemote } from '../../sync/appSettings';
import { BRAVE_MAX_SEARCHES, type SiteSearchEngine } from '../../domain/sites';
import { listTesters } from '../../sync/adminAccounts';
import {
  type Access,
  DEFAULT_FEATURE_ACCESS,
  DEFAULT_FEATURE_SWITCHES,
  FEATURE_IDS,
  type FeatureAccess,
  type FeatureId,
  type FeatureSwitches,
  type Switch,
} from '../../domain/features';
import { ADMIN_FEATURES, day } from '../../domain/adminUsers';
import { confirm } from '../../components/confirm';
import { AdminPage, Loading, NoteLine, useAction } from '../../components/admin/AdminPage';
import { useAdminStats, useLoad } from '../../components/admin/hooks';
import { Button, Card, Chip, H2, Muted, Row, useColors } from '../../components/ui';

export default function AdminFeatures() {
  return (
    <AdminPage title="Features">
      <FeatureSwitchesSetting />
      <FeatureAccessSetting />
      <SiteSearchEngineSetting />
      <TestersCard />
    </AdminPage>
  );
}

const SWITCHES: { value: Switch; label: string }[] = [
  { value: 'on', label: 'On' },
  { value: 'testers', label: 'Testers only' },
  { value: 'off', label: 'Off' },
];

function FeatureSwitchesSetting() {
  const C = useColors();
  const db = useSQLiteContext();
  const { appSettings, refresh } = useAppData();
  const saved = appSettings.featureSwitches;
  // Only your changes are kept here, over what's saved (as in Free and paid below): a page
  // opened straight away shows the saved switches once they're read, not "all on", and
  // Save can't switch back on a feature you never touched.
  const [edits, setEdits] = useState<Partial<FeatureSwitches>>({});
  const value: FeatureSwitches = { ...saved, ...edits };
  const { busy, note, setNote, run } = useAction();
  const same = FEATURE_IDS.every((id) => value[id] === saved[id]);
  const allOn = FEATURE_IDS.every((id) => value[id] === 'on');
  const set = (id: FeatureId, s: Switch) => {
    setNote(undefined);
    setEdits((e) => ({ ...e, [id]: s }));
  };

  const save = async () => {
    const off = FEATURE_IDS.filter((id) => value[id] === 'off' && saved[id] !== 'off');
    if (off.length && !(await confirm('Switch off for everyone?', `${off.map((id) => ADMIN_FEATURES[id].name).join(', ')}: nobody can use ${off.length === 1 ? 'it' : 'them'}, on any plan, until you switch ${off.length === 1 ? 'it' : 'them'} back on.`, 'Switch off', true))) {
      return;
    }
    await run(async () => {
      const sb = getSupabase();
      if (!sb) throw new Error('Admin needs the hosted app.');
      await saveFeatureSwitches(db, supabaseSettingsRemote(sb), value);
      await refresh();
      return 'Saved. The server uses it within a minute; open apps show it within seconds, others when they next open.';
    });
  };

  return (
    <Card>
      <H2>On, testers only, or off</H2>
      <Muted>
        Off: nobody can use the feature, whatever their plan (the app shows &ldquo;turned off for now&rdquo;). Testers only: just the accounts you
        marked as testers (on their page under People) and admins, whatever their plan, while you try something out. Admins can&apos;t use a
        feature that&apos;s off either. Only the hosted app checks these: with the local server, everything is on.
      </Muted>
      {FEATURE_IDS.map((id, i) => (
        <View key={id} style={{ gap: 4, paddingTop: 10, borderTopWidth: i ? 1 : 0, borderColor: C.border }}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600', flexShrink: 1 }}>{ADMIN_FEATURES[id].name}</Text>
            <Row>
              {SWITCHES.map((s) => (
                <Chip key={s.value} label={s.label} active={value[id] === s.value} onPress={() => set(id, s.value)} />
              ))}
            </Row>
          </Row>
        </View>
      ))}
      <Row>
        <Button label={busy ? 'Saving…' : 'Save for everyone'} onPress={save} disabled={busy || same} />
        {!allOn && <Button label="Turn everything on" kind="secondary" onPress={() => setEdits({ ...DEFAULT_FEATURE_SWITCHES })} disabled={busy} />}
      </Row>
      <NoteLine note={note} />
    </Card>
  );
}

function FeatureAccessSetting() {
  const C = useColors();
  const db = useSQLiteContext();
  const { appSettings, refresh } = useAppData();
  const saved = appSettings.featureAccess;
  // Only your changes are kept here, over what's saved: the saved choices show once they're
  // read, also when this is the first page opened, and Save sends no defaults you never chose.
  const [edits, setEdits] = useState<Partial<FeatureAccess>>({});
  const value: FeatureAccess = { ...saved, ...edits };
  const { busy, note, setNote, run } = useAction();
  const same = FEATURE_IDS.every((id) => value[id] === saved[id]);
  const isDefault = FEATURE_IDS.every((id) => value[id] === DEFAULT_FEATURE_ACCESS[id]);
  const set = (id: FeatureId, access: Access) => {
    setNote(undefined);
    setEdits((e) => ({ ...e, [id]: access }));
  };

  const save = () =>
    run(async () => {
      const sb = getSupabase();
      if (!sb) throw new Error('Admin needs the hosted app.');
      await saveFeatureAccess(db, supabaseSettingsRemote(sb), value);
      await refresh();
      return 'Saved. The server uses it within a minute; open apps show the new locks within seconds, others when they next open.';
    });

  return (
    <Card>
      <H2>Free and paid features</H2>
      <Muted>
        Paid features show a lock in the app for people on the free plan, and the server refuses them with &quot;This is part of the paid plan&quot;
        (no AI request is used). The paid plan, a free trial, paid time you gave someone and a free week from an invite all count as paid. Daily
        limits still apply to both plans (Plans &amp; limits). Only the hosted app has plans: with the local server, nothing is locked.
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
        {!isDefault && <Button label="Back to the defaults" kind="secondary" onPress={() => setEdits({ ...DEFAULT_FEATURE_ACCESS })} disabled={busy} />}
      </Row>
      <Muted>Default: everything free except the AI high-protein version.</Muted>
      <NoteLine note={note} />
    </Card>
  );
}

const ENGINES: { value: SiteSearchEngine; label: string }[] = [
  { value: 'ai', label: 'AI web search' },
  { value: 'brave', label: 'Brave Search (paid)' },
];

function SiteSearchEngineSetting() {
  const db = useSQLiteContext();
  const { appSettings, refresh } = useAppData();
  const saved = appSettings.siteSearchEngine;
  const [edit, setEdit] = useState<SiteSearchEngine>();
  const value = edit ?? saved;
  const { busy, note, setNote, run } = useAction();
  const { stats } = useAdminStats();
  const keySet = stats?.serverConfig?.braveSearchKey;

  const save = async () => {
    if (value === 'brave' && !(await confirm('Use Brave Search?', `Each tap of "Search my sites for me" runs one Brave search per site for each food picked, up to ${BRAVE_MAX_SEARCHES}, billed to your Brave account (answers are kept for a day, so repeats are free).`, 'Use Brave Search', false))) {
      return;
    }
    await run(async () => {
      const sb = getSupabase();
      if (!sb) throw new Error('Admin needs the hosted app.');
      await saveSiteSearchEngine(db, supabaseSettingsRemote(sb), value);
      await refresh();
      setEdit(undefined);
      return 'Saved. The server uses it within a minute; open apps within seconds.';
    });
  };

  return (
    <Card>
      <H2>Recipe site search</H2>
      <Muted>
        How &ldquo;Search my sites for me&rdquo; (Web recipes &rarr; Find on your sites) searches. AI web search is included, but many big recipe
        sites block it (allrecipes.com, seriouseats.com, bonappetit.com, epicurious.com and more): the app skips them and offers their search links
        instead. Brave Search is an ordinary search engine that searches every site, but it&apos;s a paid API. Either way, each tap counts as one of the
        Recipe-site searches in Plans &amp; limits.
      </Muted>
      <Row>
        {ENGINES.map((e) => (
          <Chip
            key={e.value}
            label={e.label}
            active={value === e.value}
            onPress={() => {
              setNote(undefined);
              setEdit(e.value);
            }}
          />
        ))}
      </Row>
      {keySet === false && (
        <Muted>
          BRAVE_SEARCH_API_KEY isn&apos;t set on Netlify, so searches use AI web search even with Brave Search picked. Get a key at
          api-dashboard.search.brave.com, add it on Netlify (mark it secret) and redeploy.
        </Muted>
      )}
      {keySet === true && <Muted>BRAVE_SEARCH_API_KEY is set on Netlify.</Muted>}
      <Button label={busy ? 'Saving…' : 'Save for everyone'} onPress={save} disabled={busy || value === saved} />
      <NoteLine note={note} />
    </Card>
  );
}

function TestersCard() {
  const C = useColors();
  const { data, error } = useLoad(listTesters);
  return (
    <Card>
      <H2>Testers</H2>
      <Muted>
        To add someone, open their account under People and turn on &ldquo;Tester&rdquo;. Admins count as testers without being listed. Their app
        shows a testers-only feature within a few minutes.
      </Muted>
      {!data ? (
        <Loading error={error} />
      ) : data.length === 0 ? (
        <Muted>No testers yet.</Muted>
      ) : (
        data.map((r) => (
          <Pressable key={r.id} onPress={() => router.navigate({ pathname: '/admin/user/[id]', params: { id: r.id } })} accessibilityRole="link">
            <Text style={{ color: C.primary, fontSize: 15 }}>
              {r.email ?? r.id} <Text style={{ color: C.muted }}>· since {day(r.since)}</Text>
            </Text>
          </Pressable>
        ))
      )}
    </Card>
  );
}
