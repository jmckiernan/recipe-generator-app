// Speech to text for voice add. Web: the browser's Web Speech API (Chrome, Edge,
// Safari). Phones: Expo has no built-in speech recognition, so the app uses the
// keyboard's dictation mic instead (see src/components/VoiceAdd.tsx).

import { Platform } from 'react-native';
import { getLanguage, localeTag, t, type TKey } from '../i18n';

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

const FRIENDLY: Record<string, TKey> = {
  'not-allowed': 'lang.speech.blocked',
  'service-not-allowed': 'lang.speech.blocked',
  'no-speech': 'lang.speech.noSpeech',
  'audio-capture': 'lang.speech.noMic',
  network: 'lang.speech.network',
};

/**
 * The language to listen in: the app's language, with the browser's own region
 * when it speaks that language ("es-AR" stays es-AR; an English browser in a
 * Spanish app listens in es-MX).
 */
export function speechLang(browser: string | undefined, lang = getLanguage()): string {
  if (browser && browser.toLowerCase().startsWith(lang)) return browser;
  return localeTag(lang);
}

/**
 * Listen until the person stops talking (or `stop()` is called).
 * `onText` gets everything heard so far, as it's heard.
 */
export function listen(handlers: { onText: (text: string) => void; onEnd: () => void; onError: (message: string) => void }): { stop: () => void } {
  const Ctor = ctor();
  if (!Ctor) {
    handlers.onError(t('lang.speech.unavailable'));
    handlers.onEnd();
    return { stop: () => {} };
  }
  const rec = new Ctor();
  rec.lang = speechLang(typeof navigator !== 'undefined' ? navigator.language : undefined);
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
    if (e.error !== 'aborted') handlers.onError(t(FRIENDLY[e.error] ?? 'lang.speech.failed'));
  };
  rec.onend = handlers.onEnd;
  rec.start();
  return { stop: () => rec.stop() };
}
