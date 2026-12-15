// Admin → Activity log: every change made from Admin (and settings or limits changed
// in the SQL Editor), newest first. Written by the database itself (0016), so it
// can't be skipped or edited from the app.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { activityLog } from '../../sync/adminControls';
import { type ActivityEntry, describeActivity } from '../../domain/adminUsers';
import { AdminPage, Loading } from '../../components/admin/AdminPage';
import { useLoad } from '../../components/admin/hooks';
import { Button, Card, Muted, useColors } from '../../components/ui';

const PAGE = 50;

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

export default function AdminActivity() {
  return (
    <AdminPage title="Activity log" intro="Every admin change: settings, limits, paid time, resets, promotion codes and recipe bank changes. Changes made in the Supabase SQL Editor show without a name.">
      <ActivityList />
    </AdminPage>
  );
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function ActivityList() {
  const { data, error, reload, setData } = useLoad(() => activityLog(PAGE));
  const [more, setMore] = useState<{ busy: boolean; done: boolean; error?: string }>({ busy: false, done: false });

  async function loadMore() {
    const last = data?.at(-1);
    if (!last) return;
    setMore({ busy: true, done: false });
    try {
      const older = await activityLog(PAGE, last.id);
      setData([...(data ?? []), ...older]);
      setMore({ busy: false, done: older.length < PAGE });
    } catch (e) {
      setMore({ busy: false, done: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <Card>
      {!data || error ? (
        <Loading error={error} />
      ) : data.length === 0 ? (
        <Muted>Nothing yet. Changes you make in Admin show up here.</Muted>
      ) : (
        <>
          {data.map((e, i) => (
            <Entry key={e.id} e={e} first={i === 0} />
          ))}
          {more.error && <Muted>{more.error}</Muted>}
          {data.length >= PAGE && !more.done ? (
            <Button label={more.busy ? 'Loading…' : 'Show older'} kind="secondary" onPress={loadMore} disabled={more.busy} />
          ) : (
            <Muted>That&apos;s everything.</Muted>
          )}
        </>
      )}
      <Button
        label="Refresh"
        kind="secondary"
        onPress={() => {
          setMore({ busy: false, done: false });
          reload();
        }}
      />
    </Card>
  );
}

function Entry({ e, first }: { e: ActivityEntry; first: boolean }) {
  const C = useColors();
  const target = e.target_user;
  // A deleted draft has no page to open.
  const recipe = (e.action === 'bank_status' || e.action === 'bank_edit') && typeof e.detail?.id === 'string' ? e.detail.id : undefined;
  return (
    <View style={{ gap: 2, paddingTop: first ? 0 : 10, borderTopWidth: first ? 0 : 1, borderColor: C.border }}>
      <Text style={{ color: C.text, fontSize: 15 }}>{describeActivity(e)}</Text>
      {target ? (
        <Pressable accessibilityRole="link" onPress={() => router.navigate({ pathname: '/admin/user/[id]', params: { id: target } })}>
          <Text style={{ color: C.primary, fontSize: 14 }}>{e.target_email ?? 'a deleted account'}</Text>
        </Pressable>
      ) : recipe ? (
        <Pressable accessibilityRole="link" onPress={() => router.navigate({ pathname: '/admin/bank/[id]', params: { id: recipe } })}>
          <Text style={{ color: C.primary, fontSize: 14 }}>Open the recipe ({recipe})</Text>
        </Pressable>
      ) : null}
      <Text style={{ color: C.muted, fontSize: 12 }}>
        {when(e.at)} · {e.actor_email ?? 'SQL Editor or server'}
      </Text>
    </View>
  );
}
