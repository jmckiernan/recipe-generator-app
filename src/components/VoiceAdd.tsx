// Voice add on My Food: a 🎤 next to the quick-add box.
// - Web: the browser listens (Web Speech API) and shows the words as they're heard.
// - Phones: Expo has no built-in speech recognition, so 🎤 opens a box for the
//   keyboard's dictation mic. Either way the words go through the quick-add parser
//   and then the same review step as "Photo of food".

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text } from 'react-native';
import { browserSpeechSupported, listen } from '../lib/speech';
import { voiceEntries } from '../domain/voiceAdd';
import { entryRows, type ReviewRow } from '../domain/foodReview';
import { FoodReview } from './FoodReview';
import { Button, useColors, Card, H2, Input, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

type Phase = 'idle' | 'listening' | 'dictating' | 'review';

/** The 🎤 button and its panel, placed separately: button beside the quick-add box, panel under it. */
export function useVoiceAdd(): { button: React.ReactNode; panel: React.ReactNode } {
  const { t } = useT();
  // Web: only where the browser can listen. Phones: the keyboard mic is always there.
  const C = useColors();
  const [available] = useState(() => Platform.OS !== 'web' || browserSpeechSupported());
  const [phase, setPhase] = useState<Phase>('idle');
  const [heard, setHeard] = useState('');
  const [error, setError] = useState<string>();
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const session = useRef<{ stop: () => void } | null>(null);
  const heardRef = useRef('');

  useEffect(() => () => session.current?.stop(), []);

  function review(text: string) {
    const r = entryRows(voiceEntries(text));
    if (!r.length) {
      setError(text.trim() ? t('food.voice.noFood') : undefined);
      setPhase(Platform.OS === 'web' ? 'idle' : 'dictating');
      return;
    }
    setRows(r);
    setPhase('review');
  }

  function start() {
    setError(undefined);
    setAdded([]);
    setHeard('');
    heardRef.current = '';
    if (Platform.OS !== 'web') return setPhase('dictating');
    setPhase('listening');
    session.current = listen({
      onText: (words) => {
        heardRef.current = words;
        setHeard(words);
      },
      onError: setError,
      onEnd: () => {
        session.current = null;
        if (heardRef.current) review(heardRef.current);
        else setPhase('idle');
      },
    });
  }

  function stop() {
    session.current?.stop();
  }

  const button = available ? (
    <Pressable
      onPress={phase === 'listening' ? stop : start}
      accessibilityRole="button"
      accessibilityLabel={phase === 'listening' ? t('food.voice.stop') : t('food.voice.start')}
      hitSlop={6}
      style={{
        width: 46,
        height: 46,
        borderRadius: 23,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: phase === 'listening' ? C.danger : C.primarySoft,
      }}
    >
      <Text style={{ fontSize: 20 }}>{phase === 'listening' ? '⏹' : '🎤'}</Text>
    </Pressable>
  ) : null;

  let panel: React.ReactNode = null;
  if (phase === 'listening') {
    panel = (
      <Card>
        <Row>
          <ActivityIndicator color={C.primary} />
          <H2>{t('food.voice.listening')}</H2>
        </Row>
        <Text style={{ fontSize: 17, color: heard ? C.text : C.muted }}>{heard || t('food.voice.sayPrompt')}</Text>
        <Button label={t('common.done')} onPress={stop} />
      </Card>
    );
  } else if (phase === 'dictating') {
    panel = (
      <Card>
        <H2>{t('food.voice.sayTitle')}</H2>
        <Muted>{t('food.voice.dictateHint')}</Muted>
        <Input value={heard} onChangeText={setHeard} autoFocus multiline placeholder={t('food.voice.wordsHere')} style={{ minHeight: 70 }} />
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
        <Row>
          <Button label={t('food.voice.review')} onPress={() => review(heard)} disabled={!heard.trim()} />
          <Button label={t('common.cancel')} kind="secondary" onPress={() => setPhase('idle')} />
        </Row>
      </Card>
    );
  } else if (phase === 'review') {
    panel = (
      <>
        {heard ? <Muted>{t('food.voice.heard', { text: heard })}</Muted> : null}
        <FoodReview
          title={t('food.voice.addTitle')}
          rows={rows}
          onAdded={(names) => {
            setAdded(names);
            setPhase('idle');
          }}
          onCancel={() => setPhase('idle')}
        />
      </>
    );
  } else if (error || added.length) {
    panel = error ? <Text style={{ color: C.danger }}>{error}</Text> : <Text style={{ color: C.primary }}>{t('food.added', { names: added.join(', ') })}</Text>;
  }

  return { button, panel };
}
