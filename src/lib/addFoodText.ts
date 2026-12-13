// Quick add: turn typed text ("2 onions, milk, cream cheese best by Jan 4") into
// food in My Food. Used by the My Food add box and the first-run setup.

import type { SQLiteDatabase } from 'expo-sqlite';
import { parseQuickAdd } from '../domain/quickAdd';
import { parseNote, parseNoteLine, type NoteItem } from '../domain/noteParser';
import type { Location } from '../domain/types';
import * as repo from '../db/repo';

/** Words that mean a line has details worth reading properly (dates, opened, sizes). */
const DETAIL = /\b(best|use|sell|expir\w*|exp|packed|opened|unopened|sealed|frozen|left|oz|lbs?|ml|use soon|\d{1,2}\/\d{1,2})\b/i;

/** Adds the foods in `text`; `where` overrides each food's usual place. Returns their names. */
export async function addFoodText(db: SQLiteDatabase, text: string, where?: Location): Promise<string[]> {
  // Several lines, or one line with dates/sizes/"opened": read it like a kitchen list.
  let notes: NoteItem[] | null = null;
  if (text.includes('\n')) notes = parseNote(text, { defaultLocation: where });
  else if (DETAIL.test(text)) {
    const one = parseNoteLine(text, { location: where });
    notes = one ? [one] : [];
  }
  if (notes) {
    for (const n of notes) {
      await repo.addItem(db, {
        name: n.name,
        count: n.count,
        qtyLevel: n.qtyLevel,
        location: where ?? n.location,
        group: n.group,
        brand: n.brand,
        size: n.size,
        opened: n.opened,
        expiresAt: n.expiresAt,
        expiryEstimated: n.expiryEstimated,
        dateKind: n.dateKind,
        notes: n.notes,
        useSoon: n.useSoon,
      });
    }
    return notes.map((n) => n.name);
  }
  const entries = parseQuickAdd(text);
  for (const e of entries) await repo.addItem(db, { ...e, location: where });
  return entries.map((e) => e.name);
}
