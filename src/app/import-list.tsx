// "Import a list": paste a kitchen list (Google Keep, Docs, Notes), check what
// the app understood, then add it all to My food in one go.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { computeExpiry, findDate, parseNote, parseNoteLine, type DateKind, type NoteItem } from '../domain/noteParser';
import { FixIssues } from '../components/FixIssues';
import { classify, GROUPS, SECTIONS } from '../domain/taxonomy';
import type { Location } from '../domain/types';
import { aiConfigured, readUnclearLines } from '../ai/client';
import { Button, useColors, Card, Chip, ExpiryBadge, H2, Input, Muted, Row } from '../components/ui';
import { Masonry, Page, SectionTitle, Segmented, useMainColumns } from '../components/layout';

const LOCATIONS: Location[] = ['fridge', 'freezer', 'pantry'];
const LOC_LABEL: Record<Location, string> = { fridge: 'Fridge', freezer: 'Freezer', pantry: 'Pantry' };
const KIND_LABEL: Record<DateKind, string> = {
  'best-by': 'Best by',
  'use-by': 'Expires (use by)',
  'sell-by': 'Sell by',
  packed: 'Packed on',
  estimated: 'Estimated',
};

interface Line extends NoteItem {
  key: number;
  include: boolean;
  /** Already in My food (same name and place). */
  existing: boolean;
}

let nextKey = 1;

export default function ImportList() {
  // Opened from the first-run setup: go back there after importing.
  const C = useColors();
  const fromSetup = useLocalSearchParams<{ from?: string }>().from === 'setup';
  const db = useSQLiteContext();
  const { items, refresh } = useAppData();
  const [text, setText] = useState('');
  const [defaultLoc, setDefaultLoc] = useState<Location | 'auto'>('auto');
  const [fixQueue, setFixQueue] = useState<number[] | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<'ai' | 'import' | null>(null);
  const [error, setError] = useState('');
  const cols = useMainColumns(0, 420, 2);

  const have = useMemo(() => new Set(items.map((i) => `${i.name}|${i.location}`)), [items]);
  const toLine = (n: NoteItem): Line => {
    const existing = have.has(`${n.name}|${n.location}`);
    return { ...n, key: nextKey++, include: !existing, existing };
  };

  function read() {
    setError('');
    const parsed = parseNote(text, { defaultLocation: defaultLoc === 'auto' ? undefined : defaultLoc });
    setLines(parsed.map(toLine));
    setOpen(null);
  }

  function update(key: number, patch: Partial<Line>) {
    setLines((ls) => (ls ?? []).map((l) => (l.key === key ? recompute({ ...l, ...patch }) : l)));
  }

  const unclear = (lines ?? []).filter((l) => l.issues.length > 0);

  /** Read each text as its own food, keeping the place and opened state of the line it came from. */
  function readParts(from: Line, texts: string[]): Line[] {
    return texts.map((t) => {
      const n = parseNoteLine(t, { location: from.location }) ?? { ...from, name: t.toLowerCase(), raw: t, issues: [] };
      return recompute({ ...toLine({ ...n, raw: from.raw, opened: n.opened ?? from.opened, issues: [] }) });
    });
  }
  const fixActions = {
    update,
    split: (key: number, texts: string[]) =>
      setLines((ls) => (ls ?? []).flatMap((l) => (l.key === key ? readParts(l, texts) : [l]))),
    addAfter: (key: number, text: string) =>
      setLines((ls) => (ls ?? []).flatMap((l) => (l.key === key ? [l, ...readParts(l, [text])] : [l]))),
  };

  async function askAi() {
    if (!lines || !unclear.length) return;
    setBusy('ai');
    setError('');
    try {
      const results = await readUnclearLines(unclear.map((l) => ({ raw: l.raw, location: l.location })));
      const byIndex = new Map<number, Line[]>();
      for (const r of results) {
        const arr = byIndex.get(r.index) ?? [];
        // If the AI couldn't read a date either, keep asking about it rather than dropping it.
        const dateIssues = unclear[r.index]?.issues.filter((i) => /date/i.test(i)) ?? [];
        arr.push(toLine({ ...r.item, issues: r.item.printedDate ? [] : dateIssues }));
        byIndex.set(r.index, arr);
      }
      const replace = new Map(unclear.map((l, i) => [l.key, byIndex.get(i)]));
      setLines(lines.flatMap((l) => (replace.has(l.key) ? (replace.get(l.key) ?? [{ ...l }]) : [l])));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the AI.');
    } finally {
      setBusy(null);
    }
  }

  async function importAll() {
    if (!lines) return;
    setBusy('import');
    try {
      for (const l of lines.filter((x) => x.include)) {
        await repo.addItem(db, {
          name: l.name,
          count: l.count,
          qtyLevel: l.qtyLevel,
          location: l.location,
          group: l.group,
          brand: l.brand,
          size: l.size,
          opened: l.opened,
          expiresAt: l.expiresAt,
          expiryEstimated: l.expiryEstimated,
          dateKind: l.dateKind,
          notes: l.notes,
          useSoon: l.useSoon,
        });
      }
      await refresh();
      if (fromSetup && router.canGoBack()) router.back();
      else router.replace('/fridge');
    } finally {
      setBusy(null);
    }
  }

  if (!lines) {
    return (
      <Page title="Import a list" subtitle="Paste your kitchen notes and FridgeChef sorts them out." maxWidth={900}>
        <Card>
          <H2>Paste your list</H2>
          <Muted>
            Copy everything from Google Keep, Google Docs, or Notes and paste it below. Put “Fridge”, “Freezer”, and “Pantry” on their
            own lines to say where things are. Write whatever you know: “unopened”, sizes, “best by Jan 4th 2027”, “expires 12/20/26”,
            “use soon”.
          </Muted>
          <Input
            value={text}
            onChangeText={setText}
            multiline
            placeholder={'Fridge\nTwo Philadelphia cream cheese, unopened, best by January 4th 2027\nHalf a bag of spinach\n\nFreezer\nShrimp, frostbite, use soon'}
            style={{ minHeight: 260, textAlignVertical: 'top' }}
          />
          <Segmented
            label="Foods without a Fridge / Freezer / Pantry heading go in"
            options={[
              { label: 'Auto', value: 'auto' as Location | 'auto' },
              ...LOCATIONS.map((l) => ({ label: LOC_LABEL[l], value: l as Location | 'auto' })),
            ]}
            value={defaultLoc}
            onChange={setDefaultLoc}
          />
          <Muted>Auto puts each food where it usually lives (milk in the fridge, rice in the pantry).</Muted>
          <Button label="Read my list" onPress={read} disabled={!text.trim()} />
        </Card>
      </Page>
    );
  }

  const included = lines.filter((l) => l.include).length;
  const sections = SECTIONS.map((s) => ({ s, group: lines.filter((l) => GROUPS[l.group].section === s.id) })).filter(
    (x) => x.group.length > 0,
  );

  return (
    <>
    <FixIssues visible={!!fixQueue} queue={fixQueue ?? []} lines={lines} actions={fixActions} onClose={() => setFixQueue(null)} />
    <Page
      title="Check your list"
      subtitle={`${lines.length} foods found${unclear.length ? ` · ${unclear.length} need a look` : ''}`}
      maxWidth={1100}
    >
      <Card>
        <Muted>
          Tap a food to fix anything. Dates with ~ are estimates from the type of food and whether it’s opened. Foods already in My
          food are unticked.
        </Muted>
        {unclear.length > 0 && (
          <Text style={{ color: C.warn, fontWeight: '600' }}>
            {unclear.length} line{unclear.length === 1 ? '' : 's'} weren’t clear (marked below).
          </Text>
        )}
        <Row>
          <Button label={busy === 'import' ? 'Adding…' : `Import ${included} item${included === 1 ? '' : 's'}`} onPress={importAll} disabled={!included || !!busy} />
          {unclear.length > 0 && (
            <Button label={`Fix ${unclear.length} issue${unclear.length === 1 ? '' : 's'}`} onPress={() => setFixQueue(unclear.map((l) => l.key))} disabled={!!busy} />
          )}
          {unclear.length > 0 && aiConfigured() && (
            <Button
              label={busy === 'ai' ? 'Reading…' : 'Let AI try'}
              kind="secondary"
              onPress={askAi}
              disabled={!!busy}
            />
          )}
          <Button label="Edit the text" kind="secondary" onPress={() => setLines(null)} disabled={!!busy} />
        </Row>
        {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
      </Card>

      <Masonry
        columns={cols}
        blocks={sections.map(({ s, group }) => ({
          key: s.id,
          weight: group.length + 1,
          node: (
          <View style={{ gap: 8 }}>
            <SectionTitle right={<Muted>{group.length}</Muted>}>
              {s.icon} {s.label}
            </SectionTitle>
            {group.map((l) => (
              <LineCard
                key={l.key}
                line={l}
                open={open === l.key}
                onToggle={() => setOpen(open === l.key ? null : l.key)}
                onChange={(p) => update(l.key, p)}
              />
            ))}
          </View>
          ),
        }))}
      />
    </Page>
    </>
  );
}

/** Re-work the group and date after an edit. */
function recompute(l: Line): Line {
  const group = l.group;
  const kind = l.printedDate ? (l.dateKind === 'estimated' ? 'best-by' : l.dateKind) : 'estimated';
  const { expiresAt, estimated } = computeExpiry({
    group,
    location: l.location,
    opened: l.opened,
    printedDate: l.printedDate,
    kind,
    today: new Date(),
  });
  return { ...l, group, dateKind: kind, expiresAt, expiryEstimated: estimated };
}

function details(l: Line): string {
  const bits = [l.count > 1 ? `×${l.count}` : '', l.qtyLevel !== 'full' ? (l.qtyLevel === 'half' ? 'half left' : 'a little left') : '', l.size ?? '', l.brand ?? ''];
  if (l.opened === true) bits.push('opened');
  if (l.opened === false) bits.push('sealed');
  return bits.filter(Boolean).join(' · ');
}

function LineCard({
  line: l,
  open,
  onToggle,
  onChange,
}: {
  line: Line;
  open: boolean;
  onToggle: () => void;
  onChange: (p: Partial<Line>) => void;
}) {
  const C = useColors();
  const [name, setName] = useState(l.name);
  const [date, setDate] = useState(l.printedDate ?? '');
  const [count, setCount] = useState(String(l.count));
  const g = GROUPS[l.group];
  const flagged = l.issues.length > 0;

  function saveName() {
    const n = name.trim().toLowerCase();
    if (!n || n === l.name) return;
    onChange({ name: n, group: classify(n) });
  }
  function saveDate() {
    const t = date.trim();
    if (!t) return onChange({ printedDate: undefined });
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : findDate(t, new Date())?.date;
    if (iso) {
      setDate(iso);
      onChange({ printedDate: iso, issues: l.issues.filter((i) => !/date/i.test(i)) });
    }
  }
  function saveCount() {
    const n = Math.max(1, Math.round(Number(count)) || 1);
    setCount(String(n));
    onChange({ count: n });
  }

  return (
    <Card style={{ ...(flagged ? { borderColor: C.warn, borderWidth: 1 } : null), ...(!l.include ? { opacity: 0.55 } : null) }}>
      <Row style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <Pressable
          onPress={() => onChange({ include: !l.include })}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: l.include }}
          accessibilityLabel={`Import ${l.name}`}
          hitSlop={8}
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            borderWidth: 2,
            borderColor: l.include ? C.primary : C.border,
            backgroundColor: l.include ? C.primary : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 2,
          }}
        >
          {l.include ? <Text style={{ color: C.onPrimary, fontSize: 13, fontWeight: '700' }}>✓</Text> : null}
        </Pressable>
        <Pressable onPress={onToggle} accessibilityRole="button" style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <Text style={{ fontSize: 16, color: C.text, flexShrink: 1 }} numberOfLines={2}>
              {l.name}
              {l.useSoon ? <Text style={{ color: C.warn }}> · use soon</Text> : null}
            </Text>
            <ExpiryBadge expiresAt={l.expiresAt} estimated={l.expiryEstimated} dateKind={l.dateKind} />
          </Row>
          <Text style={{ fontSize: 13, color: C.muted }} numberOfLines={2}>
            {[g.label, LOC_LABEL[l.location], details(l)].filter(Boolean).join(' · ')}
          </Text>
          {l.existing ? <Text style={{ fontSize: 13, color: C.muted }}>Already in My food</Text> : null}
          {l.issues.map((i) => (
            <Text key={i} style={{ fontSize: 13, color: C.warn }}>
              {i}
            </Text>
          ))}
        </Pressable>
      </Row>
      {open && (
        <View style={{ gap: 10, marginTop: 8 }}>
          <Text style={{ fontSize: 12, color: C.muted }}>From your list: “{l.raw}”</Text>
          <Row>
            <Input value={name} onChangeText={setName} onBlur={saveName} onSubmitEditing={saveName} style={{ flex: 1, minWidth: 160 }} />
            <Input
              value={count}
              onChangeText={setCount}
              onBlur={saveCount}
              onSubmitEditing={saveCount}
              keyboardType="number-pad"
              accessibilityLabel="How many"
              style={{ width: 64 }}
            />
          </Row>
          <Segmented
            label="Where"
            options={LOCATIONS.map((x) => ({ label: LOC_LABEL[x], value: x }))}
            value={l.location}
            onChange={(x) => onChange({ location: x })}
          />
          <Segmented
            label="Opened?"
            options={[
              { label: 'Sealed', value: 'sealed' },
              { label: 'Opened', value: 'opened' },
              { label: 'Not sure', value: 'unknown' },
            ]}
            value={l.opened === true ? 'opened' : l.opened === false ? 'sealed' : 'unknown'}
            onChange={(v) => onChange({ opened: v === 'opened' ? true : v === 'sealed' ? false : undefined })}
          />
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Printed date
            </Text>
            <Row>
              <Input
                value={date}
                onChangeText={setDate}
                onBlur={saveDate}
                onSubmitEditing={saveDate}
                placeholder="e.g. Jan 4 2027 or 2027-01-04"
                style={{ flex: 1, minWidth: 160 }}
              />
            </Row>
            {l.printedDate ? (
              <Row>
                {(['best-by', 'use-by', ...(l.dateKind === 'sell-by' || l.dateKind === 'packed' ? [l.dateKind] : [])] as DateKind[]).map((k) => (
                  <Chip key={k} label={KIND_LABEL[k]} active={l.dateKind === k} onPress={() => onChange({ dateKind: k })} />
                ))}
              </Row>
            ) : (
              <Muted>No printed date: estimated from the type of food.</Muted>
            )}
          </View>
          <Row>
            <Chip label={l.useSoon ? 'Use soon ✓' : 'Use soon'} active={l.useSoon} onPress={() => onChange({ useSoon: !l.useSoon })} />
            {l.issues.length > 0 && <Chip label="Looks right" onPress={() => onChange({ issues: [] })} />}
          </Row>
        </View>
      )}
    </Card>
  );
}

