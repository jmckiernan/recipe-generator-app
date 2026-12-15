// Cook mode timers: find the times a recipe step mentions ("simmer 10 minutes",
// "bake 25–30 min", "1 hour 15 minutes") so each can be a tap-to-start countdown.
// For a range, the timer uses the lower number and the label keeps the range.

import { t } from '../i18n';

export interface StepTime {
  /** Countdown length in seconds (the lower end of a range). */
  seconds: number;
  /** What to show on the button: "10 min", "25–30 min", "1 hr 15 min". */
  label: string;
  /** The text it came from, as written in the step. */
  text: string;
  /** Where that text starts in the step. */
  at: number;
}

const WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, sixty: 60,
};
const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

const N = String.raw`(?:\d+\s+\d\/\d|\d\/\d|\d*[½¼¾⅓⅔]|\d+(?:\.\d+)?|forty-five|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|sixty)`;
const HOUR = String.raw`(?:hours?|hrs?)`;
const MIN = String.raw`(?:minutes?|mins?)`;
const SEC = String.raw`(?:seconds?|secs?)`;
const RANGE = String.raw`\s*(?:-|–|—|to|or)\s*`;

// "1 hour 15 minutes", "1 hr and 15 min", "1 to 1½ hours", "25–30 minutes", "half an hour", "30 seconds".
const TIME = new RegExp(
  String.raw`\b(?:(half an? hour)|(${N})(?:${RANGE}(${N}))?[\s-]*(${HOUR}|${MIN}|${SEC})(?:,?\s*(?:and\s+)?(${N})(?:${RANGE}(${N}))?[\s-]*(${MIN}))?)(?![a-z])`,
  'gi',
);

function num(s: string): number {
  const t = s.trim().toLowerCase();
  if (t in WORDS) return WORDS[t];
  const mixed = t.match(/^(\d+)\s+(\d)\/(\d)$/);
  if (mixed) return +mixed[1] + +mixed[2] / +mixed[3];
  const frac = t.match(/^(\d)\/(\d)$/);
  if (frac) return +frac[1] / +frac[2];
  const uni = t.match(/^(\d*)([½¼¾⅓⅔])$/);
  if (uni) return (uni[1] ? +uni[1] : 0) + FRACTIONS[uni[2]];
  return parseFloat(t);
}

function unitSeconds(unit: string): number {
  const u = unit.toLowerCase();
  if (u.startsWith('h')) return 3600;
  if (u.startsWith('s')) return 1;
  return 60;
}

/** 600 → "10 min", 4500 → "1 hr 15 min", 30 → "30 sec", 5400 → "1½ hr". */
export function formatDuration(seconds: number): string {
  const sec = t('plan.time.sec');
  const hr = t('plan.time.hr');
  if (seconds < 60) return `${Math.round(seconds)} ${sec}`;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (!h) return `${m} min`;
  if (m === 30) return `${h}½ ${hr}`;
  return m ? `${h} ${hr} ${m} min` : `${h} ${hr}`;
}

/** Seconds left as a clock: 599 → "9:59", 3725 → "1:02:05". */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Every time mentioned in a step, in order. Times of 0 and over 24 hours are skipped. */
export function parseStepTimes(step: string): StepTime[] {
  const out: StepTime[] = [];
  for (const m of step.matchAll(TIME)) {
    const [text, half, a, b, unit, a2, b2, unit2] = m;
    const at = m.index ?? 0;
    if (half) {
      out.push({ seconds: 1800, label: '30 min', text, at });
      continue;
    }
    // "a" / "an" only count right before the unit: "an hour", not "a pan for 5 minutes".
    const per = unitSeconds(unit);
    const low = num(a) * per;
    const high = b ? num(b) * per : undefined;
    const extraLow = a2 ? num(a2) * unitSeconds(unit2) : 0;
    const extraHigh = b2 ? num(b2) * unitSeconds(unit2) : extraLow;
    const seconds = Math.round(low + extraLow);
    if (!(seconds > 0) || seconds > 24 * 3600) continue;
    const top = high !== undefined ? Math.round(high + extraLow) : a2 && b2 ? Math.round(low + extraHigh) : undefined;
    const label = top !== undefined && top > seconds ? rangeLabel(seconds, top) : formatDuration(seconds);
    out.push({ seconds, label, text: text.trim(), at });
  }
  return out;
}

// Said right before a time that's a limit or a warning, not something to count down:
// "don't leave them much past an hour", "longer than 10 minutes and it turns bitter",
// "or up to 2 hours", "serve within 30 minutes". "No more than 2 minutes" is still a timer.
const LIMIT_BEFORE = /\b(?:past|beyond|longer than|more than|up to|within)\s+(?:about\s+|around\s+|roughly\s+)?$/i;
const MOST_BEFORE = /\bno (?:more|longer) than\s+(?:about\s+|around\s+|roughly\s+)?$/i;

/** The times in a step worth a tap-to-start timer in cook mode: every time it mentions, but limits and warnings. */
export function stepTimers(step: string): StepTime[] {
  return parseStepTimes(step).filter((st) => {
    const before = step.slice(0, st.at);
    return MOST_BEFORE.test(before) || !LIMIT_BEFORE.test(before);
  });
}

/** "25–30 min", "1–1½ hr", "45 min–1 hr". */
function rangeLabel(low: number, high: number): string {
  const a = formatDuration(low);
  const b = formatDuration(high);
  const unit = (s: string) => s.replace(/^[\d½]+\s*/, '');
  const units = [t('plan.time.sec'), 'min', t('plan.time.hr')].map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const single = new RegExp(`^[\\d½]+ (${units.join('|')})$`);
  if (unit(a) === unit(b) && single.test(a) && single.test(b)) {
    return `${a.split(' ')[0]}–${b}`;
  }
  return `${a}–${b}`;
}
