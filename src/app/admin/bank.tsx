// Admin → Recipe bank: the shared recipes every phone downloads. Counts, search and
// filters; tap a recipe to read it, publish, retire, bring it back or edit it
// (bank/[id].tsx). Drafts are visible to the admin only (0017_admin_recipe_bank.sql).
// Writing new recipes, versions and nutrition stays with the bank tool
// (scripts/recipe-bank/README.md).

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { BANK_PAGE, type BankQuery, bankSummary, searchBank } from '../../sync/adminBank';
import { bankMeta, type BankListRow, type BankOrigin, type BankStatus, type BankSummary, STATUS_LABEL, VARIANT_LABEL } from '../../domain/adminBank';
import { day } from '../../domain/adminUsers';
import { AdminPage, Loading } from '../../components/admin/AdminPage';
import { useLoad } from '../../components/admin/hooks';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from '../../components/ui';
import type { PressState } from '../../components/layout';

const STATUSES: { value: BankQuery['status']; label: string }[] = [
  { value: 'all', label: 'Any status' },
  { value: 'draft', label: 'Drafts' },
  { value: 'published', label: 'Published' },
  { value: 'retired', label: 'Retired' },
];

const ORIGINS: { value: BankOrigin | 'all'; label: string }[] = [
  { value: 'all', label: 'Any source' },
  { value: 'generated', label: 'Bank tool' },
  { value: 'ai-request', label: 'AI requests' },
  { value: 'builtin', label: 'Built-in' },
  { value: 'editor', label: 'By hand' },
];

const START: BankQuery = { text: '', status: 'all', origin: 'all', mainOnly: false };

const n = (v: number) => v.toLocaleString('en-US');

export default function AdminBank() {
  return (
    <AdminPage
      title="Recipe bank"
      intro="The shared recipes every phone downloads. Review drafts, publish, retire or bring recipes back, and fix a recipe's details. Phones pick up changes at their next check, within about 6 hours."
    >
      <Bank />
    </AdminPage>
  );
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function Bank() {
  const [query, setQuery] = useState<BankQuery>(START);
  const [typed, setTyped] = useState('');
  const summary = useLoad(bankSummary);
  return (
    <>
      <SummaryCard
        s={summary.data}
        error={summary.error}
        pick={(status) => {
          setTyped('');
          setQuery({ ...START, status });
        }}
      />
      <Results query={query} setQuery={setQuery} typed={typed} setTyped={setTyped} />
      <ToolCard />
    </>
  );
}

function SummaryCard({ s, error, pick }: { s?: BankSummary; error?: string; pick: (s: BankStatus) => void }) {
  const C = useColors();
  return (
    <Card>
      <H2>In the bank</H2>
      {!s || error ? (
        <Loading error={error} />
      ) : (
        <>
          <Row>
            <Count label="Published" value={n(s.published)} sub={s.published_versions ? `${n(s.published_versions)} of them versions` : undefined} onPress={() => pick('published')} />
            <Count
              label="Drafts waiting"
              value={n(s.draft)}
              sub={s.draft_ai_request ? `${n(s.draft_ai_request)} from AI requests` : undefined}
              onPress={() => pick('draft')}
              strong={s.draft > 0}
            />
            <Count label="Retired" value={n(s.retired)} onPress={() => pick('retired')} />
          </Row>
          <Text style={{ color: C.muted, fontSize: 13 }}>
            Last change {day(s.last_change_at)}
            {s.newest_draft_at ? ` · newest draft ${day(s.newest_draft_at)}` : ''}
          </Text>
        </>
      )}
    </Card>
  );
}

function Count({ label, value, sub, onPress, strong }: { label: string; value: string; sub?: string; onPress: () => void; strong?: boolean }) {
  const C = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. Show them`}
      onPress={onPress}
      style={({ hovered, pressed }: PressState) => ({
        minWidth: 150,
        padding: 10,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: strong ? C.primary : C.border,
        backgroundColor: hovered || pressed ? C.primarySoft : 'transparent',
        gap: 2,
      })}
    >
      <Text style={{ color: C.muted, fontSize: 13 }}>{label}</Text>
      <Text style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>{value}</Text>
      {sub ? <Text style={{ color: C.muted, fontSize: 12 }}>{sub}</Text> : null}
    </Pressable>
  );
}

function Results({
  query,
  setQuery,
  typed,
  setTyped,
}: {
  query: BankQuery;
  setQuery: (q: BankQuery) => void;
  typed: string;
  setTyped: (t: string) => void;
}) {
  const { data, error, loading, setData } = useLoad(() => searchBank(query), JSON.stringify(query));
  const [more, setMore] = useState<{ busy: boolean; error?: string }>({ busy: false });
  const search = () => setQuery({ ...query, text: typed.trim() });

  async function loadMore() {
    if (!data) return;
    setMore({ busy: true });
    try {
      const next = await searchBank(query, Math.ceil(data.rows.length / BANK_PAGE));
      setData({ rows: [...data.rows, ...next.rows.filter((r) => !data.rows.some((d) => d.id === r.id))], total: next.total });
      setMore({ busy: false });
    } catch (e) {
      setMore({ busy: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <Card>
      <Row style={{ alignItems: 'center' }}>
        <Input
          value={typed}
          onChangeText={setTyped}
          onSubmitEditing={search}
          placeholder="Title or id"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={{ flex: 1, minWidth: 200 }}
        />
        <Button label="Search" onPress={search} />
        {query.text ? (
          <Button
            label="Clear"
            kind="secondary"
            onPress={() => {
              setTyped('');
              setQuery({ ...query, text: '' });
            }}
          />
        ) : null}
      </Row>
      <Row>
        {STATUSES.map((s) => (
          <Chip key={s.value} label={s.label} active={query.status === s.value} onPress={() => setQuery({ ...query, status: s.value })} />
        ))}
      </Row>
      <Row>
        {ORIGINS.map((o) => (
          <Chip key={o.value} label={o.label} active={query.origin === o.value} onPress={() => setQuery({ ...query, origin: o.value })} />
        ))}
        <Chip label="Main recipes only" active={query.mainOnly} onPress={() => setQuery({ ...query, mainOnly: !query.mainOnly })} />
      </Row>
      {!data || error ? (
        <Loading error={error} />
      ) : (
        <>
          <H2>{`${n(data.total)} ${data.total === 1 ? 'recipe' : 'recipes'}${loading ? ' …' : ''}`}</H2>
          {data.rows.length === 0 ? (
            <Muted>Nothing matches. Try fewer words, or another filter.</Muted>
          ) : (
            <View>
              {data.rows.map((r, i) => (
                <BankLine key={r.id} r={r} first={i === 0} />
              ))}
            </View>
          )}
          {more.error ? <Muted>{more.error}</Muted> : null}
          {data.rows.length < data.total ? (
            <Button label={more.busy ? 'Loading…' : `Show more (${n(data.total - data.rows.length)} left)`} kind="secondary" onPress={loadMore} disabled={more.busy} />
          ) : null}
        </>
      )}
    </Card>
  );
}

function statusColor(C: ReturnType<typeof useColors>, status: BankStatus): string {
  return status === 'published' ? C.primary : status === 'draft' ? C.warn : C.muted;
}

function BankLine({ r, first }: { r: BankListRow; first: boolean }) {
  const C = useColors();
  const what = [r.variant ? VARIANT_LABEL[r.variant] : '', r.origin === 'ai-request' ? 'AI request' : '', bankMeta(r)].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.navigate({ pathname: '/admin/bank/[id]', params: { id: r.id } })}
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
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{r.title}</Text>
        <Text style={{ color: C.muted, fontSize: 13 }}>{what}</Text>
        <Text style={{ color: C.muted, fontSize: 12 }}>
          {r.id} · changed {day(r.updated_at)}
        </Text>
      </View>
      <Row style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
        <Text style={{ color: statusColor(C, r.status), fontSize: 13, fontWeight: '600' }}>{STATUS_LABEL[r.status]}</Text>
        <Text style={{ color: C.primary, fontSize: 20 }}>›</Text>
      </Row>
    </Pressable>
  );
}

function ToolCard() {
  return (
    <Card>
      <H2>What still needs the bank tool</H2>
      <Muted>
        Writing new recipes, their quick and high-protein versions, nutrition and the baby-friendly reviews all run from the command line
        (scripts/recipe-bank/README.md). Drafts from people&apos;s AI requests are rough: usually run “npm run bank -- import-ai” to have them written
        in full rather than publishing them as they are.
      </Muted>
      <Muted>
        Fixed a published recipe here? “npm run bank -- load --update-published” replaces whole recipes, so leave that dish out of it, or make
        the same fix in recipe-bank/edits.json.
      </Muted>
    </Card>
  );
}
