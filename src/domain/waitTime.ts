// Long unattended waits a recipe needs before you can eat it: "freeze 24 hours"
// (Ninja Creami pints), "refrigerate at least 4 hours", "chill overnight",
// "soak 8 hours", "let rise 1½ hours". The recipe's `minutes` often leaves these
// out, so a 10-minute Creami ice cream would otherwise count as quick.
//
// Used by the app (time filters, labels, Tonight) and by scripts/recipe-bank
// (the 'quick' tag), so both agree. Pure and offline.

import { parseStepTimes } from './cookTimes';
import type { Recipe } from './types';
import { t, type TKey } from '../i18n';

export type WaitKind = 'freeze' | 'chill' | 'soak' | 'marinate' | 'rise' | 'set' | 'rest' | 'cool' | 'cure' | 'overnight';

export interface WaitAhead {
  /** The shortest the wait can be, in hours ("8-12 hours" → 8, overnight → 8). */
  hours: number;
  kind: WaitKind;
  /** The step says "overnight". */
  overnight: boolean;
}

/** Waits shorter than this aren't worth planning around ("chill 20 minutes"). */
export const LONG_WAIT_HOURS = 1;
/** "Overnight" counts as this many hours. */
const OVERNIGHT_HOURS = 8;

// The verb that says what kind of wait it is. Order matters: the first match wins.
const KINDS: [WaitKind, RegExp][] = [
  ['freeze', /\b(freez\w*|freezer)\b/],
  ['marinate', /\b(marinat\w*|brin(e|ed|ing))\b/],
  ['soak', /\bsoak\w*\b/],
  ['rise', /\b(rise|rises|rising|proof\w*|double[sd]? in size)\b/],
  ['cure', /\bcur(e|es|ed|ing)\b/],
  ['chill', /\b(chill\w*|refrigerat\w*|fridge)\b/],
  ['set', /\b(set|sets|setting|firm\w*)\b/],
  ['cool', /\bcool\w*\b/],
  ['rest', /\b(rest|rests|resting|sit|sits|stand|stands)\b/],
];

// A clause about storing leftovers or an optional longer time, not a wait you need:
// "store in the fridge up to 3 days", "keeps frozen 1 month", "chill up to 4 hours",
// "or soak overnight", "if you have time".
const OPTIONAL_BEFORE =
  /\b(up to|within|no (more|longer) than|at most|keeps?|kept|stor(e|es|ed|ing)(?!-)|leftovers?|lasts?|make[- ]ahead|can be|will keep|if (you|time)|optional\w*)\b|\bor\b[^,]{0,30}$|\b(remove|discard|take\b[^.]{0,40}\bout)\b[^.]{0,60}\bafter\s*$/;
// Said after the time or "overnight": "soak 8 hours if you have time", "(overnight is even better)",
// "(longer, even overnight, if you have time)". "Remove from the marinade after 24 hours" is a limit.
const OPTIONAL_AFTER = /^[\s,]*(if (you have (the )?time|time allows|you can|you like|desired|you want)|is (even )?better|is best|is ideal)\b/;
const OPTIONAL_NIGHT = /\b(up to|no (more|longer) than|at most|even)\s+overnight\b|\bovernight (is|works)\b|\bovernight,?\s+if (you have (the )?time|time allows|you can)\b/;
const OPTIONAL_CLAUSE = /^\s*(or|optionally|if\b|to make ahead|make ahead|for make-ahead)/;
// Cooking that takes hours belongs in `minutes`, not here ("dry for 6 hours", "slow cook 8 hours").
const COOKING = /\b(bake|baking|roast\w*|simmer\w*|braise\w*|cook\w*|dehydrat\w*|dry|dries|drying|smok\w*|slow cooker|pressure)\b/;

/** Split a step into clauses: sentences, semicolons and brackets, so "(or chill 1 hour)" stands alone. */
function clauses(step: string): string[] {
  return step
    .toLowerCase()
    .split(/(?<=[.!?])\s+|;|\(|\)|,\s*(?=or\b)/)
    .map((c) => c.trim())
    .filter(Boolean);
}

function kindOf(clause: string): WaitKind | undefined {
  return KINDS.find(([, re]) => re.test(clause))?.[0];
}

/** The longest required wait in one step, or undefined. */
function stepWait(step: string): WaitAhead | undefined {
  let best: WaitAhead | undefined;
  const take = (w: WaitAhead) => {
    if (!best || w.hours > best.hours) best = w;
  };
  for (const clause of clauses(step)) {
    if (OPTIONAL_CLAUSE.test(clause)) continue;
    const kind = kindOf(clause);
    const times = parseStepTimes(clause);
    // "Thaw in the fridge overnight or in cool water for 10 minutes": the short way is fine.
    if (/\bor\b/.test(clause) && times.some((t) => t.seconds < LONG_WAIT_HOURS * 3600)) continue;
    let found = false;
    for (const t of times) {
      const at = clause.indexOf(t.text.toLowerCase());
      const before = at >= 0 ? clause.slice(0, at) : clause;
      if (OPTIONAL_BEFORE.test(before)) continue;
      if (at >= 0 && OPTIONAL_AFTER.test(clause.slice(at + t.text.length))) continue;
      found = true;
      const hours = t.seconds / 3600;
      if (hours < LONG_WAIT_HOURS || !kind || COOKING.test(before)) continue;
      // "At least 6 hours or overnight" reads as overnight; "at least 1 hour, up to overnight" doesn't.
      take({ hours, kind, overnight: /\bovernight\b/.test(clause) && !OPTIONAL_NIGHT.test(clause) });
    }
    // "Refrigerate overnight", "soak the beans overnight": no number, but a real wait.
    const night = clause.match(/\bovernight\b/);
    if (night && !found && !OPTIONAL_BEFORE.test(clause.slice(0, night.index)) && !OPTIONAL_NIGHT.test(clause)) {
      take({ hours: OVERNIGHT_HOURS, kind: kind ?? 'overnight', overnight: true });
    }
  }
  return best;
}

/**
 * The longest wait of an hour or more the steps need that isn't already counted
 * in `minutes` (a no-bake pie listed at 250 min with "refrigerate 4 hours" has
 * nothing extra). Null when there's none.
 */
export function waitAhead(recipe: Pick<Recipe, 'steps' | 'minutes'>): WaitAhead | null {
  let best: WaitAhead | undefined;
  for (const step of recipe.steps ?? []) {
    const w = stepWait(step);
    if (w && (!best || w.hours > best.hours)) best = w;
  }
  if (!best) return null;
  if (best.hours * 60 <= (recipe.minutes || 0)) return null;
  return best;
}

/** Minutes until you can eat: the stated time plus any wait it leaves out. */
export function readyMinutes(recipe: Pick<Recipe, 'steps' | 'minutes'>): number {
  const w = waitAhead(recipe);
  return (recipe.minutes || 0) + (w ? Math.round(w.hours * 60) : 0);
}

/** The verb for a kind of wait, in the app language ("freeze", "chill", ...). */
const verb = (kind: WaitKind) => t(`plan.wait.verbs.${kind}` as TKey);

/** "24 h", "1½ h", "overnight". */
export function waitDuration(w: WaitAhead): string {
  if (w.overnight) return t('plan.wait.overnight');
  const h = Math.floor(w.hours);
  const half = w.hours - h >= 0.5 ? '½' : '';
  return `${h || ''}${half} h`.replace(/^ /, '');
}

/** "freeze 24 h", "chill overnight", "soak 8 h". */
export function waitPhrase(w: WaitAhead): string {
  return t('plan.wait.phrase', { verb: verb(w.kind), duration: waitDuration(w) });
}

/** True when a long wait means you'd need to start the day before (or earlier) to eat tonight. */
export function startDayBefore(w: WaitAhead | null): boolean {
  return !!w && (w.overnight || w.hours >= 6);
}
