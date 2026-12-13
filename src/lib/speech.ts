// Speech to text for voice add. Web: the browser's Web Speech API (Chrome, Edge,
// Safari). Phones: Expo has no built-in speech recognition, so the app uses the
// keyboard's dictation mic instead (see src/components/VoiceAdd.tsx).

import { Platform } from 'react-native';

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | undefined {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

/** True when this browser can listen (the 🎤 hides otherwise on the web). */
export const browserSpeechSupported = (): boolean => Boolean(ctor());

const FRIENDLY: Record<string, string> = {
  'not-allowed': 'Microphone access was blocked. Allow it in your browser’s site settings to talk to FridgeChef.',
  'service-not-allowed': 'Microphone access was blocked. Allow it in your browser’s site settings to talk to FridgeChef.',
  'no-speech': 'Didn’t hear anything. Tap 🎤 and try again.',
  'audio-capture': 'No microphone found.',
  network: 'Speech recognition needs an internet connection.',
};

/**
 * Listen until the person stops talking (or `stop()` is called).
 * `onText` gets everything heard so far, as it's heard.
 */
export function listen(handlers: { onText: (text: string) => void; onEnd: () => void; onError: (message: string) => void }): { stop: () => void } {
  const Ctor = ctor();
  if (!Ctor) {
    handlers.onError('Speech isn’t available in this browser. Type instead.');
    handlers.onEnd();
    return { stop: () => {} };
  }
  const rec = new Ctor();
  rec.lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';
  rec.continuous = false;
  rec.interimResults = true;
  const finals: string[] = [];
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finals[i] = r[0].transcript;
      else interim += r[0].transcript;
    }
    handlers.onText([...finals.filter(Boolean), interim].join(' ').replace(/\s+/g, ' ').trim());
  };
  rec.onerror = (e) => {
    if (e.error !== 'aborted') handlers.onError(FRIENDLY[e.error] ?? 'Couldn’t hear that. Try again.');
  };
  rec.onend = handlers.onEnd;
  rec.start();
  return { stop: () => rec.stop() };
}
