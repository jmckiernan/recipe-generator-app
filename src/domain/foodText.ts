// Read typed food ("2 onions, milk, cream cheese best by Jan 4") into the foods to put in
// My Food. A line is split into its foods first, then each food is read on its own: one
// with details (dates, opened, sizes, use soon) by the note reader, a plain one by quick
// add. Pure; src/lib/addFoodText.ts saves what this finds.

import type { Location, QtyLevel } from './types';
import { THAWED, type GroupId } from './taxonomy';
import { parseQuickAdd } from './quickAdd';
import { namesNoFood, onlyDetails, parseNote, parseNoteLine, writtenDates, type DateKind, type NoteItem } from './noteParser';
import { plainTyped } from './typedAmount';

/** One food to add, as My Food stores it (repo.addItem). */
export interface FoodEntry {
  name: string;
  count: number;
  qtyLevel: QtyLevel;
  location?: Location;
  group?: GroupId;
  brand?: string;
  size?: string;
  opened?: boolean;
  expiresAt?: string;
  expiryEstimated?: boolean;
  dateKind?: DateKind;
  notes?: string;
  useSoon?: boolean;
}

/** Words that mean a food has details worth reading properly (dates, opened, sizes), English and Spanish. */
const DETAIL =
  /\b(best|use|sell|expir\w*|exp|packed|opened|unopened|sealed|frozen|left|oz|lbs?|ml|use soon|\d{1,2}\/\d{1,2}|venc\w*|caduc\w*|consumir|envasad[oa]|abiert[oa]s?|sin abrir)\b/i;

/**
 * What separates foods on one line. Not "and": in "mac and cheese best by Jan 4" it is part
 * of the name. A plain food still splits on "and" in quick add ("milk and eggs").
 */
const BREAK = /[,;+]/g;

interface Part {
  text: string;
  /** Read it with the note reader, not quick add. */
  details: boolean;
}

/** How a food is kept, written after it: "frozen", "flash frozen", "previously frozen", "congelados". */
const KEPT = /\b(?:(?:previously|never|not|non)[\s-])?(?:(?:flash|fresh|quick|deep)\s+)?frozen\b|\b(?:(?:previamente|nunca|no)\s)?congelad[oa]s?\b/gi;

/**
 * A piece that only says how the food before it is kept, maybe with details: "peas, frozen",
 * "salmon, previously frozen", "pollo, congelado", "corn, frozen, best by Jan 4".
 */
function keptOnly(text: string): boolean {
  const rest = text.replace(KEPT, ' ');
  if (rest === text) return false;
  const left = rest.replace(/[()]/g, ' ').trim();
  return !left || onlyDetails(left);
}

function foodParts(line: string): Part[] {
  // Pieces between breaks, except breaks inside a date ("best by January 4, 2027").
  const dates = writtenDates(line);
  const pieces: { start: number; end: number }[] = [];
  let start = 0;
  for (const m of line.matchAll(BREAK)) {
    if (dates.some((d) => d.start <= m.index && m.index < d.end)) continue;
    pieces.push({ start, end: m.index });
    start = m.index + 1;
  }
  pieces.push({ start, end: line.length });

  // A piece that names no food ("opened", "best by Jan 4", "8 oz", "Costco", "frozen") belongs
  // to the food before it, or to the first food when it comes before any.
  const parts: { start: number; end: number; details: boolean }[] = [];
  let lead: number | undefined;
  for (const p of pieces) {
    const text = line.slice(p.start, p.end);
    if (!text.trim()) continue;
    if (onlyDetails(text) || keptOnly(text)) {
      const last = parts[parts.length - 1];
      if (last) {
        last.end = p.end;
        last.details = true;
      } else lead ??= p.start;
      continue;
    }
    const details = lead !== undefined || DETAIL.test(text) || THAWED.test(text) || writtenDates(text).length > 0;
    parts.push({ start: lead ?? p.start, end: p.end, details });
    lead = undefined;
  }
  // Nothing but details: keep it whole, as one line.
  if (lead !== undefined) parts.push({ start: lead, end: line.length, details: true });
  return parts.map((p) => ({ text: line.slice(p.start, p.end).trim(), details: p.details }));
}

/**
 * One typed line split into its foods, each with its own details:
 * "2 onions, milk, cream cheese best by Jan 4" → ["2 onions", "milk", "cream cheese best by Jan 4"];
 * "cream cheese, opened, best by January 4, 2027" stays one food.
 */
export function splitFoods(line: string): string[] {
  return foodParts(line).map((p) => p.text);
}

/**
 * The same food twice in one go ("milk, milk"): one food with both counts, as a pasted list
 * reads it. Only when nothing else about them differs.
 */
function sameFood(a: FoodEntry, b: FoodEntry): boolean {
  return (
    a.name === b.name &&
    a.location === b.location &&
    a.qtyLevel === 'full' &&
    b.qtyLevel === 'full' &&
    (a.size ?? '') === (b.size ?? '') &&
    (a.brand ?? '') === (b.brand ?? '') &&
    (a.opened ?? null) === (b.opened ?? null) &&
    (a.expiresAt ?? '') === (b.expiresAt ?? '') &&
    (a.dateKind ?? '') === (b.dateKind ?? '') &&
    !a.notes &&
    !b.notes &&
    !a.useSoon &&
    !b.useSoon
  );
}

/** The foods in typed text; `location` overrides each food's usual place. */
export function readFoodText(typed: string, opts: { location?: Location; today?: Date } = {}): FoodEntry[] {
  const text = plainTyped(typed);
  const where = opts.location;
  const fromNote = (n: NoteItem): FoodEntry => ({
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
  // Several lines: read it like a kitchen list. A line that names no food ("12", "best by
  // Jan 4", "Costco") adds nothing: there's no review step here to give it a name.
  if (text.includes('\n')) {
    return parseNote(text, { defaultLocation: where, today: opts.today })
      .filter((n) => !namesNoFood(n))
      .map(fromNote);
  }
  const foods: FoodEntry[] = [];
  for (const part of foodParts(text)) {
    if (part.details) {
      const n = parseNoteLine(part.text, { location: where, today: opts.today });
      if (n && !namesNoFood(n)) foods.push(fromNote(n));
    } else {
      for (const e of parseQuickAdd(part.text)) foods.push({ ...e, location: where });
    }
  }
  const merged: FoodEntry[] = [];
  for (const f of foods) {
    const twin = merged.find((m) => sameFood(m, f));
    if (twin) twin.count += f.count;
    else merged.push(f);
  }
  return merged;
}
