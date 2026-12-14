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

type Phase = 'idle' | 'listening' | 'dictating' | 'review';

/** The 🎤 button and its panel, placed separately: button beside the quick-add box, panel under it. */
export function useVoiceAdd(): { button: React.ReactNode; panel: React.ReactNode } {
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
      setError(text.trim() ? 'Couldn’t pick out any food in that. Try “chicken, two peppers and rice”.' : undefined);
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
      onText: (t) => {
        heardRef.current = t;
        setHeard(t);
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
      accessibilityLabel={phase === 'listening' ? 'Stop listening' : 'Add food by voice'}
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
          <H2>Listening…</H2>
        </Row>
        <Text style={{ fontSize: 17, color: heard ? C.text : C.muted }}>{heard || 'Say what you bought, like “chicken, two peppers and rice”.'}</Text>
        <Button label="Done" onPress={stop} />
      </Card>
    );
  } else if (phase === 'dictating') {
    panel = (
      <Card>
        <H2>Say what you bought</H2>
        <Muted>Tap the 🎙 microphone on your keyboard and talk, e.g. “I just bought chicken, two peppers and rice”. Then tap Review.</Muted>
        <Input value={heard} onChangeText={setHeard} autoFocus multiline placeholder="Your words appear here" style={{ minHeight: 70 }} />
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
        <Row>
          <Button label="Review" onPress={() => review(heard)} disabled={!heard.trim()} />
          <Button label="Cancel" kind="secondary" onPress={() => setPhase('idle')} />
        </Row>
      </Card>
    );
  } else if (phase === 'review') {
    panel = (
      <>
        {heard ? <Muted>Heard: “{heard}”</Muted> : null}
        <FoodReview
          title="Add what you said"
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
    panel = error ? <Text style={{ color: C.danger }}>{error}</Text> : <Text style={{ color: C.primary }}>Added: {added.join(', ')}</Text>;
  }

  return { button, panel };
}
