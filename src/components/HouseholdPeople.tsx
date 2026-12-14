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
import { useT } from '../i18n/LanguageProvider';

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
  const { t } = useT();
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
    Alert.alert(t('account.people.removeTitle', { name: p.name }), t('account.people.removeBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.remove'), style: 'destructive', onPress: doIt },
    ]);
  };

  return (
    <Card>
      <H2>{t('account.people.title')}</H2>
      <Muted>{t('account.people.intro')}</Muted>

      <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }}>{t('account.people.you')}</Text>
      <Row>
        {PORTIONS.map((p) => (
          <Chip key={p.value} label={p.label} active={(profile.portion ?? 'adult') === p.value} onPress={() => setMine({ portion: p.value })} />
        ))}
        <Chip label={t('account.people.prefersMild')} active={!!profile.mild} onPress={() => setMine({ mild: !profile.mild })} />
      </Row>

      {people.map((p) =>
        draft?.id === p.id ? (
          <PersonForm key={p.id} draft={draft} onChange={setDraft} onSave={save} onCancel={() => setDraft(null)} onRemove={() => remove(p)} />
        ) : (
          <View key={p.id} style={{ paddingVertical: 4, gap: 2 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 16, color: C.text }}>
                {p.name} · {portionLabel(p.portion)}
                {p.mild ? ` · ${t('account.people.prefersMildLower')}` : ''}
              </Text>
              <Chip label={t('common.edit')} onPress={() => setDraft(toDraft(p))} />
            </Row>
            <Muted>
              {p.allergies.length ? t('account.people.allergiesList', { list: p.allergies.join(', ') }) : t('account.people.noAllergies')}
              {p.dislikes.length ? ` · ${t('account.people.dislikesList', { list: p.dislikes.join(', ') })}` : ''}
            </Muted>
          </View>
        ),
      )}

      {draft && !draft.id ? (
        <PersonForm draft={draft} onChange={setDraft} onSave={save} onCancel={() => setDraft(null)} />
      ) : (
        !draft && <Button label={t('account.people.addPerson')} kind="secondary" onPress={() => setDraft(EMPTY)} />
      )}

      {hh.household && tableMissing && people.length > 0 && (
        <Muted>{t('account.people.savedLocally')}</Muted>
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
  const { t } = useT();
  const C = useColors();
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  return (
    <View style={{ gap: 8, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.border }}>
      <Input value={draft.name} onChangeText={(name) => set({ name })} placeholder={t('account.people.namePlaceholder')} maxLength={40} accessibilityLabel={t('account.people.name')} />
      <Input
        value={draft.allergies}
        onChangeText={(allergies) => set({ allergies })}
        placeholder={t('account.people.allergiesPlaceholder')}
        accessibilityLabel={t('account.people.allergies')}
      />
      <Input
        value={draft.dislikes}
        onChangeText={(dislikes) => set({ dislikes })}
        placeholder={t('account.people.dislikesPlaceholder')}
        accessibilityLabel={t('account.people.dislikes')}
      />
      <Row>
        {PORTIONS.map((p) => (
          <Chip key={p.value} label={p.label} active={draft.portion === p.value} onPress={() => set({ portion: p.value })} />
        ))}
        <Chip label={t('account.people.prefersMild')} active={draft.mild} onPress={() => set({ mild: !draft.mild })} />
      </Row>
      <Row>
        <Button label={draft.id ? t('common.save') : t('common.add')} disabled={!draft.name.trim()} onPress={onSave} />
        <Chip label={t('common.cancel')} onPress={onCancel} />
        {onRemove && <Chip label={t('common.remove')} onPress={onRemove} />}

      </Row>
    </View>
  );
}
