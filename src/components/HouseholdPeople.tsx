// "People you cook for" on the Household screen: your own portion and spice
// preference, and people without an account (usually kids) with their name,
// allergies, dislikes, portion size and "prefers mild". Works without signing
// in; in a household, any member can add or change them and everyone sees it.

import { useState } from 'react';
import { Platform, Alert, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { removePerson, savePerson } from '../db/people';
import { parseFoodList, PORTIONS, portionLabel, type Person, type PortionSize } from '../domain/household';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from './ui';

interface Draft {
  id?: string;
  name: string;
  allergies: string;
  dislikes: string;
  portion: PortionSize;
  mild: boolean;
}

const EMPTY: Draft = { name: '', allergies: '', dislikes: '', portion: 'child', mild: false };
const toDraft = (p: Person): Draft => ({ ...p, allergies: p.allergies.join(', '), dislikes: p.dislikes.join(', ') });

export function HouseholdPeople() {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, people, household: hh, refresh } = useAppData();
  const [draft, setDraft] = useState<Draft | null>(null);
  const tableMissing = hh.sync.missing?.includes('household_people');

  const setMine = async (patch: { portion?: PortionSize; mild?: boolean }) => {
    const p = await getProfile(db);
    await saveProfile(db, { ...p, ...patch });
    await refresh();
  };

  const save = async () => {
    if (!draft || !draft.name.trim()) return;
    await savePerson(db, {
      id: draft.id,
      name: draft.name,
      allergies: parseFoodList(draft.allergies),
      dislikes: parseFoodList(draft.dislikes),
      portion: draft.portion,
      mild: draft.mild,
    });
    setDraft(null);
    await refresh();
  };

  const remove = (p: Person) => {
    const doIt = async () => {
      await removePerson(db, p.id);
      setDraft(null);
      await refresh();
    };
    if (Platform.OS === 'web') return doIt();
    Alert.alert(`Remove ${p.name}?`, 'Suggestions will stop avoiding their allergies.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: doIt },
    ]);
  };

  return (
    <Card>
      <H2>People you cook for</H2>
      <Muted>
        Add kids and anyone else without an account. Their allergies are always avoided. Dislikes and &quot;prefers mild&quot; only rank recipes
        lower, so you can still pick them. Portion sizes set how many servings to make.
      </Muted>

      <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }}>You</Text>
      <Row>
        {PORTIONS.map((p) => (
          <Chip key={p.value} label={p.label} active={(profile.portion ?? 'adult') === p.value} onPress={() => setMine({ portion: p.value })} />
        ))}
        <Chip label="Prefers mild" active={!!profile.mild} onPress={() => setMine({ mild: !profile.mild })} />
      </Row>

      {people.map((p) =>
        draft?.id === p.id ? (
          <PersonForm key={p.id} draft={draft} onChange={setDraft} onSave={save} onCancel={() => setDraft(null)} onRemove={() => remove(p)} />
        ) : (
          <View key={p.id} style={{ paddingVertical: 4, gap: 2 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 16, color: C.text }}>
                {p.name} · {portionLabel(p.portion)}
                {p.mild ? ' · prefers mild' : ''}
              </Text>
              <Chip label="Edit" onPress={() => setDraft(toDraft(p))} />
            </Row>
            <Muted>
              {p.allergies.length ? `Allergies: ${p.allergies.join(', ')}` : 'No allergies listed'}
              {p.dislikes.length ? ` · Doesn't like: ${p.dislikes.join(', ')}` : ''}
            </Muted>
          </View>
        ),
      )}

      {draft && !draft.id ? (
        <PersonForm draft={draft} onChange={setDraft} onSave={save} onCancel={() => setDraft(null)} />
      ) : (
        !draft && <Button label="Add a person without an account" kind="secondary" onPress={() => setDraft(EMPTY)} />
      )}

      {hh.household && tableMissing && people.length > 0 && (
        <Muted>
          Saved on this device. They&apos;ll be shared with your household once its database is updated (household_people).
        </Muted>
      )}
    </Card>
  );
}

function PersonForm({
  draft,
  onChange,
  onSave,
  onCancel,
  onRemove,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  onSave: () => void;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const C = useColors();
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  return (
    <View style={{ gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.border }}>
      <Input value={draft.name} onChangeText={(name) => set({ name })} placeholder="Name, e.g. Sam" maxLength={40} accessibilityLabel="Name" />
      <Input
        value={draft.allergies}
        onChangeText={(allergies) => set({ allergies })}
        placeholder="Allergies, e.g. peanuts, dairy"
        accessibilityLabel="Allergies"
      />
      <Input
        value={draft.dislikes}
        onChangeText={(dislikes) => set({ dislikes })}
        placeholder="Doesn't like, e.g. mushrooms, olives"
        accessibilityLabel="Dislikes"
      />
      <Row>
        {PORTIONS.map((p) => (
          <Chip key={p.value} label={p.label} active={draft.portion === p.value} onPress={() => set({ portion: p.value })} />
        ))}
        <Chip label="Prefers mild" active={draft.mild} onPress={() => set({ mild: !draft.mild })} />
      </Row>
      <Row>
        <Button label={draft.id ? 'Save' : 'Add'} disabled={!draft.name.trim()} onPress={onSave} />
        <Chip label="Cancel" onPress={onCancel} />
        {onRemove && <Chip label="Remove" onPress={onRemove} />}
      </Row>
    </View>
  );
}
