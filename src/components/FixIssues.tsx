// Step through the list lines the reader wasn't sure about, one at a time,
// with fixes that fit each problem (pick the date, split two foods, add a food).

import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { dateCandidates, findDate, suggestSplit, TWO_FOODS, type NoteItem } from '../domain/noteParser';
import { localeTag } from '../i18n';
import { useT } from '../i18n/LanguageProvider';
import { Button, useColors, Chip, Input, Muted, Row } from './ui';

export interface FixLine extends NoteItem {
  key: number;
  include: boolean;
}

export interface FixActions {
  /** Change a line (clears the issues you pass in `resolved`). */
  update: (key: number, patch: Partial<FixLine>) => void;
  /** Replace a line with several foods read from these texts. */
  split: (key: number, texts: string[]) => void;
  /** Add another food read from this text, next to the line. */
  addAfter: (key: number, text: string) => void;
}

const fmt = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(localeTag(), { month: 'short', day: 'numeric', year: 'numeric' });

export function FixIssues({
  visible,
  queue,
  lines,
  actions,
  onClose,
}: {
  visible: boolean;
  /** Keys of the lines to go through, fixed when the walkthrough opens. */
  queue: number[];
  lines: FixLine[];
  actions: FixActions;
  onClose: () => void;
}) {
  const { t } = useT();
  const C = useColors();
  const [step, setStep] = useState(0);
  const key = queue[step];
  const line = lines.find((l) => l.key === key);
  const last = step >= queue.length - 1;

  function next() {
    if (last) {
      setStep(0);
      onClose();
    } else setStep(step + 1);
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.overlay, alignItems: 'center', justifyContent: 'center', padding: 16 }}>
        <View style={{ width: '100%', maxWidth: 560, maxHeight: '92%', backgroundColor: C.card, borderRadius: 18, overflow: 'hidden' }}>
          <Row style={{ justifyContent: 'space-between', padding: 16, paddingBottom: 8, flexWrap: 'nowrap' }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              {t('tonight.fix.header', { step: Math.min(step + 1, queue.length), total: queue.length })}
            </Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10}>
              <Text style={{ fontSize: 22, color: C.muted }}>×</Text>
            </Pressable>
          </Row>
          <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 14 }} keyboardShouldPersistTaps="handled">
            {line ? (
              <Step key={`${line.key}-${line.issues.join('|')}`} line={line} actions={actions} onDone={next} />
            ) : (
              <>
                <Muted>{t('tonight.fix.alreadySorted')}</Muted>
                <Button label={last ? t('common.done') : t('common.next')} onPress={next} />
              </>
            )}
          </ScrollView>
          <Row style={{ justifyContent: 'space-between', padding: 16, borderTopWidth: 1, borderTopColor: C.border }}>
            <Chip label={t('tonight.fix.back')} onPress={() => setStep(Math.max(0, step - 1))} />
            <Chip label={last ? t('common.done') : t('tonight.fix.skipForNow')} onPress={next} />
          </Row>
        </View>
      </View>
    </Modal>
  );
}

function Step({ line, actions, onDone }: { line: FixLine; actions: FixActions; onDone: () => void }) {
  const C = useColors();
  const { t } = useT();
  const dateIssue = line.issues.find((i) => /date|fecha/i.test(i));
  const twoFoods = line.issues.includes(TWO_FOODS);
  const split = twoFoods ? suggestSplit(line.name) : undefined;
  const [name, setName] = useState(line.name);
  const [typed, setTyped] = useState('');
  const [parts, setParts] = useState<string[]>(split ?? []);
  const [extra, setExtra] = useState('');
  const candidates = dateIssue ? dateCandidates(line.raw) : [];
  const others = line.issues.filter((i) => i !== dateIssue && i !== TWO_FOODS);

  const clear = (issue?: string) => line.issues.filter((i) => i !== issue);
  const saveName = () => {
    const n = name.trim().toLowerCase();
    if (n && n !== line.name) actions.update(line.key, { name: n });
  };

  function setDate(iso: string | undefined) {
    saveName();
    // "expires 15 2027" is a use-by date; otherwise assume best-by.
    const kind = /expir|use (?:or freeze )?by|used by|freeze by/i.test(line.raw) ? 'use-by' : 'best-by';
    actions.update(line.key, { printedDate: iso, dateKind: iso ? kind : 'estimated', issues: clear(dateIssue) });
    if (clear(dateIssue).length === 0) onDone();
  }

  return (
    <>
      <View style={{ backgroundColor: C.bg, borderRadius: 12, padding: 12, gap: 4 }}>
        <Muted>{t('tonight.fix.fromYourList')}</Muted>
        <Text style={{ fontSize: 16, color: C.text }}>“{line.raw}”</Text>
      </View>

      <View style={{ gap: 6 }}>
        <Label>{t('tonight.fix.food')}</Label>
        <Input value={name} onChangeText={setName} onBlur={saveName} onSubmitEditing={saveName} />
      </View>

      {dateIssue && (
        <View style={{ gap: 8 }}>
          <Text style={{ color: C.warn, fontWeight: '600' }}>{dateIssue}</Text>
          {candidates.length > 0 && <Label>{t('tonight.fix.didYouMean')}</Label>}
          <Row>
            {candidates.map((c) => (
              <Chip key={c} label={fmt(c)} onPress={() => setDate(c)} />
            ))}
          </Row>
          <Row>
            <Input
              value={typed}
              onChangeText={setTyped}
              placeholder={t('tonight.fix.typeDate')}
              style={{ flex: 1, minWidth: 180 }}
              onSubmitEditing={() => {
                const d = /^\d{4}-\d{2}-\d{2}$/.test(typed.trim()) ? typed.trim() : findDate(typed, new Date())?.date;
                if (d) setDate(d);
              }}
            />
            <Chip
              label={t('tonight.fix.useThisDate')}
              onPress={() => {
                const d = /^\d{4}-\d{2}-\d{2}$/.test(typed.trim()) ? typed.trim() : findDate(typed, new Date())?.date;
                if (d) setDate(d);
              }}
            />
          </Row>
          <Chip label={t('tonight.fix.noDate')} onPress={() => setDate(undefined)} />
        </View>
      )}

      {twoFoods && (
        <View style={{ gap: 8 }}>
          <Text style={{ color: C.warn, fontWeight: '600' }}>{t('food.notes.twoFoods')}</Text>
          <Label>{t('tonight.fix.splitInto')}</Label>
          {parts.map((p, i) => (
            <Input key={i} value={p} onChangeText={(v) => setParts(parts.map((x, j) => (j === i ? v : x)))} />
          ))}
          <Row>
            <Chip label={t('tonight.fix.another')} onPress={() => setParts([...parts, ''])} />
          </Row>
          <Row>
            <Button
              label={t('tonight.fix.splitIntoCount', { count: parts.filter((p) => p.trim()).length })}
              onPress={() => {
                actions.split(line.key, parts.filter((p) => p.trim()));
                onDone();
              }}
              disabled={parts.filter((p) => p.trim()).length < 2}
            />
            <Button
              label={t('tonight.fix.oneFood')}
              kind="secondary"
              onPress={() => {
                saveName();
                actions.update(line.key, { issues: clear(TWO_FOODS) });
                if (clear(TWO_FOODS).length === 0) onDone();
              }}
            />
          </Row>
        </View>
      )}

      {others.map((o) => (
        <Text key={o} style={{ color: C.warn, fontWeight: '600' }}>
          {o}
        </Text>
      ))}

      <View style={{ gap: 6 }}>
        <Label>{t('tonight.fix.anotherFood')}</Label>
        <Row>
          <Input value={extra} onChangeText={setExtra} placeholder={t('tonight.fix.anotherPlaceholder')} style={{ flex: 1, minWidth: 180 }} />
          <Chip
            label={t('common.add')}
            onPress={() => {
              if (!extra.trim()) return;
              actions.addAfter(line.key, extra.trim());
              setExtra('');
            }}
          />
        </Row>
      </View>

      <Row>
        <Button
          label={t('tonight.fix.looksRight')}
          onPress={() => {
            saveName();
            actions.update(line.key, { issues: [] });
            onDone();
          }}
        />
        <Button
          label={t('tonight.fix.dontImport')}
          kind="secondary"
          onPress={() => {
            actions.update(line.key, { include: false, issues: [] });
            onDone();
          }}
        />
      </Row>
    </>
  );
}

function Label({ children }: { children: string }) {
  const C = useColors();
  return <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{children}</Text>;
}
