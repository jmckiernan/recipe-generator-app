// Admin → Free & paid: which features need the paid plan. Saved in app_settings
// (paid_features); the server reads it within a minute and refuses paid features to
// free accounts, and phones show the locks after their next settings check.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { getSupabase } from '../../sync/supabase';
import { saveFeatureAccess, supabaseSettingsRemote } from '../../sync/appSettings';
import { type Access, DEFAULT_FEATURE_ACCESS, FEATURE_IDS, type FeatureAccess, type FeatureId } from '../../domain/features';
import { ADMIN_FEATURES } from '../../domain/adminUsers';
import { AdminPage, NoteLine, useAction } from '../../components/admin/AdminPage';
import { Button, Card, Chip, H2, Muted, Row, useColors } from '../../components/ui';

export default function AdminFeatures() {
  return (
    <AdminPage title="Free & paid">
      <FeatureAccessSetting />
    </AdminPage>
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
      return 'Saved. The server uses it within a minute; phones show the new locks within about 30 minutes.';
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
