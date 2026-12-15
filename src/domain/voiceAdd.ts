// Turn what someone said ("I just bought chicken, two peppers and rice") into
// quick-add entries. Speech has fillers and lead-ins that typed text doesn't.
// Spanish works too: "compré pollo, dos pimientos y arroz; el helado en el congelador".

import type { Location } from './types';
import { holdHalfAndHalf } from './normalize';
import { parseQuickAdd, type ParsedEntry } from './quickAdd';

/** Phrases that introduce food rather than name it; each becomes a separator. Longer phrases first. */
const LEAD_INS = [
  /\b(i|we)('ve| have)?\s+(just\s+|also\s+)?(bought|got|gotten|picked up|grabbed|purchased|added|have)\b/g,
  /\b(i|we)('ve| have)\s+got\b/g,
  /\b(there'?s|there is|there are|add|put|plus)\b/g,
  /\b(please|thanks|thank you)\b/g,
  /\b(um+|uh+|er+|okay|ok|so|also|then|oh)\b/g,
  /\b(to|in|into|on)\s+(my food|my list|the list|my fridge list)\b/g,
  // Spanish. \b doesn't see accented letters as word characters, so those use (?=\s|$|,).
  /(^|\s)(acabo de comprar|acabamos de comprar|compr[eé]|compramos|traje|trajimos|tengo|tenemos|agrega|agregar|añade|añadir|pon|ponle|hay|tambi[eé]n|adem[aá]s|y luego|luego)(?=\s|$|,)/g,
  /(^|\s)(por favor|gracias|eh+|este|pues|bueno|o sea)(?=\s|$|,)/g,
  /(^|\s)(a|en)\s+(mi comida|mi lista|la lista)(?=\s|$|,)/g,
];

const PLACE =
  /\s+(in|into|for|to|en|para)\s+(the\s+|my\s+|el\s+|la\s+|mi\s+)?(fridge|freezer|pantry|cupboard|cabinet|refri|refrigerador|nevera|heladera|congelador|despensa|alacena)\s*$/;
const PLACE_WORD: Record<string, Location> = {
  fridge: 'fridge',
  freezer: 'freezer',
  pantry: 'pantry',
  cupboard: 'pantry',
  cabinet: 'pantry',
  refri: 'fridge',
  refrigerador: 'fridge',
  nevera: 'fridge',
  heladera: 'fridge',
  congelador: 'freezer',
  despensa: 'pantry',
  alacena: 'pantry',
};

/** Lowercase, punctuation as separators, lead-ins removed. */
export function cleanSpoken(text: string): string {
  let s = ` ${text.toLowerCase()} `.replace(/[.!?]+/g, ',');
  for (const re of LEAD_INS) s = s.replace(re, ',');
  return s
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .join(', ');
}

/** Spoken text → entries, each with a place when one was said ("ice cream in the freezer"). */
export function voiceEntries(text: string): (ParsedEntry & { location?: Location })[] {
  const out: (ParsedEntry & { location?: Location })[] = [];
  // Half and half is one food, though it has "and" in it.
  for (const part of holdHalfAndHalf(cleanSpoken(text)).split(/,|\n|;|\band\b|\by\b|\+/i)) {
    let seg = part.trim();
    if (!seg) continue;
    const place = seg.match(PLACE);
    let location: Location | undefined;
    if (place) {
      location = PLACE_WORD[place[3]];
      seg = seg.slice(0, place.index).trim();
    }
    for (const e of parseQuickAdd(seg)) out.push(location ? { ...e, location } : e);
  }
  return out;
}
