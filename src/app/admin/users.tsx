// Admin → People: find an account by part of its email (or its whole id) to help
// them. Opens on the newest sign-ups. The search runs in the database
// (admin_find_users in 0016_admin_controls.sql), which only answers the admin.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { findUsers } from '../../sync/adminControls';
import { day, type UserHit } from '../../domain/adminUsers';
import { AdminPage, Loading } from '../../components/admin/AdminPage';
import { useLoad } from '../../components/admin/hooks';
import { Button, Card, H2, Input, Muted, Row, useColors } from '../../components/ui';
import type { PressState } from '../../components/layout';

const REASON: Record<string, string> = { plan: 'Paid', household: 'Family · household', gift: 'Paid · gift', invite: 'Paid · invite' };

/** The short plan word on a row: "Free", "Paid · gift", "Family"… */
const planWord = (u: UserHit) => (!u.paid_reason ? 'Free' : u.paid_reason === 'plan' && u.plan === 'family' ? 'Family' : REASON[u.paid_reason]);

export default function AdminUsers() {
  return (
    <AdminPage title="People" intro="Search by part of an email, or paste a whole account id. Tap someone to see their plan, usage, invites and household.">
      <PeopleSearch />
    </AdminPage>
  );
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function PeopleSearch() {
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const { data, error } = useLoad(() => findUsers(query), query);
  const search = () => setQuery(typed.trim());

  return (
    <>
      <Card>
        <Row style={{ alignItems: 'center' }}>
          <Input
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={search}
            placeholder="Email or account id"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={{ flex: 1, minWidth: 200 }}
          />
          <Button label="Search" onPress={search} />
          {query ? (
            <Button
              label="Newest"
              kind="secondary"
              onPress={() => {
                setTyped('');
                setQuery('');
              }}
            />
          ) : null}
        </Row>
      </Card>
      <Card>
        <H2>{query ? `Matches for “${query}”` : 'Newest accounts'}</H2>
        {data === undefined || error ? (
          <Loading error={error} />
        ) : data.length === 0 ? (
          <Muted>No accounts match. Check the spelling, or try a shorter part of the email.</Muted>
        ) : (
          <>
            {data.map((u, i) => (
              <UserRow key={u.id} u={u} first={i === 0} />
            ))}
            {data.length >= 25 && <Muted>Showing the first 25. Type more of the email to narrow it down.</Muted>}
          </>
        )}
      </Card>
    </>
  );
}

function UserRow({ u, first }: { u: UserHit; first: boolean }) {
  const C = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.navigate({ pathname: '/admin/user/[id]', params: { id: u.id } })}
      style={({ hovered, pressed }: PressState) => ({
        paddingVertical: 10,
        paddingHorizontal: 6,
        borderTopWidth: first ? 0 : 1,
        borderColor: C.border,
        borderRadius: 6,
        backgroundColor: hovered || pressed ? C.primarySoft : 'transparent',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
      })}
    >
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{u.email ?? '(no email)'}</Text>
        <Text style={{ color: C.muted, fontSize: 13 }}>
          Joined {day(u.created_at)} · last sign-in {day(u.last_sign_in_at)}
        </Text>
      </View>
      <Row style={{ alignItems: 'center' }}>
        <Text style={{ color: u.paid_reason ? C.primary : C.muted, fontSize: 13, fontWeight: '600' }}>{planWord(u)}</Text>
        <Text style={{ color: C.primary, fontSize: 20 }}>›</Text>
      </Row>
    </Pressable>
  );
}
