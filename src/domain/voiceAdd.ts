// Turn what someone said ("I just bought chicken, two peppers and rice") into
// quick-add entries. Speech has fillers and lead-ins that typed text doesn't.
// Spanish works too: "compré pollo, dos pimientos y arroz; el helado en el congelador".

import type { Location } from './types';
import { parseQuickAdd, quickAddParts, type ParsedEntry } from './quickAdd';
import { THAWED } from './taxonomy';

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

/** How a food is kept, said with it: "frozen", "flash frozen", "previously frozen", "congelados". */
const KEPT = /\b(?:(?:previously|never|not|non)[\s-])?(?:(?:flash|fresh|quick|deep)\s+)?frozen\b|\b(?:(?:previamente|nunca|no)\s)?congelad[oa]s?\b/g;
/** Every thaw word in a piece: "thawed", "thawed out", "defrosted", "descongelada". */
const THAW_WORDS = new RegExp(THAWED.source, 'gi');

/** One food as said: its words, and where and how it's kept when that was said too. */
interface Said {
  text: string;
  location?: Location;
  /** The thaw word said with it ("thawed", "descongelado"): frozen once, kept in the fridge now. */
  thawed?: string;
}

/** A spoken piece, with its thaw words and the place said at its end ("in the freezer") taken out of its words. */
function readSaid(piece: string): Said {
  const thaw = THAWED.exec(piece);
  // A space first, so a piece that is only a place ("in the freezer") reads as one.
  let words = ` ${piece.replace(THAW_WORDS, ' ')}`.replace(/\s+/g, ' ');
  let location: Location | undefined;
  const place = words.match(PLACE);
  if (place) {
    location = PLACE_WORD[place[3]];
    words = words.slice(0, place.index);
  }
  return { text: words.trim(), location, thawed: thaw?.[0].replace(/\s+/g, ' ') };
}

/** Two pieces said one after the other, as one food. */
function join(first: Said, then: Said): Said {
  return { text: `${first.text} ${then.text}`.trim(), location: then.location ?? first.location, thawed: first.thawed ?? then.thawed };
}

/** A food heard, with a place when one was said, and a note when it was said to be thawed. */
export type VoiceEntry = ParsedEntry & { location?: Location; notes?: string };

/**
 * Spoken text → entries, each with a place when one was said ("ice cream in the freezer").
 * Thawed food ("ground beef, thawed") is kept as quick add keeps it: the thaw word is its
 * note, not its name, and it goes in the fridge unless a place was said.
 */
export function voiceEntries(text: string): VoiceEntry[] {
  const foods: Said[] = [];
  let lead: Said | undefined;
  // Split as quick add splits: "mac and cheese and milk" is two foods.
  for (const piece of quickAddParts(cleanSpoken(text))) {
    const said = readSaid(piece);
    // A piece that only says how or where the food is kept ("frozen", "thawed", "in the
    // freezer") goes with the food it's said after (or before, when it comes first), not a
    // food of its own.
    if (!said.text.replace(KEPT, ' ').trim()) {
      if (foods.length) foods[foods.length - 1] = join(foods[foods.length - 1], said);
      else lead = lead ? join(lead, said) : said;
      continue;
    }
    foods.push(lead ? join(lead, said) : said);
    lead = undefined;
  }
  const out: VoiceEntry[] = [];
  for (const food of foods) {
    // Thawed food is kept in the fridge, even food bought frozen ("frozen chicken, thawed").
    const location = food.location ?? (food.thawed ? 'fridge' : undefined);
    for (const e of parseQuickAdd(food.text)) {
      out.push({ ...e, ...(location ? { location } : {}), ...(food.thawed ? { notes: food.thawed } : {}) });
    }
  }
  return out;
}
