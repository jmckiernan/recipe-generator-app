// Adults come in sizes: a 6'5", 250 lb adult eats a lot more than a 110 lb one.
// Smaller, average, larger and very large adults (about 1,500 / 2,000 / 2,500 /
// 3,000+ calories a day) set how many servings a meal needs, and a household
// database from before 0021 gets them as plain "adult".

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isPortionSize,
  legacyPortion,
  planTable,
  portionLabel,
  portionMultiplier,
  portionSummary,
  PORTIONS,
  servingsFor,
  type Person,
} from '../src/domain/household';
import { supabaseRemote, toMember } from '../src/sync/householdApi';
import { setLanguage } from '../src/i18n';

afterEach(() => setLanguage('en'));

describe('adult sizes', () => {
  it('scale an adult serving by daily calories (2,000 = one serving)', () => {
    expect(portionMultiplier('small_adult')).toBe(0.75);
    expect(portionMultiplier('adult')).toBe(1);
    expect(portionMultiplier('large_adult')).toBe(1.25);
    expect(portionMultiplier('xl_adult')).toBe(1.5);
  });

  it('are shown as one row of adults, smallest first, and one of kids', () => {
    expect(PORTIONS.filter((p) => p.group === 'adult').map((p) => p.label)).toEqual([
      'Smaller adult',
      'Adult',
      'Larger adult',
      'Very large adult',
    ]);
    expect(PORTIONS.filter((p) => p.group === 'kid').map((p) => p.value)).toEqual(['teen', 'child', 'small']);
    expect(PORTIONS.every((p) => isPortionSize(p.value))).toBe(true);
  });

  it('make a big adult and a small adult need more than two average servings', () => {
    expect(servingsFor(['xl_adult', 'small_adult'])).toBe(2.3);
    expect(servingsFor(['large_adult', 'adult', 'child'])).toBe(2.9);
    expect(portionSummary(['xl_adult', 'small_adult', 'adult', 'xl_adult'])).toBe('1 smaller adult, 1 adult, 2 very large adults');
  });

  it('count for you and for the people you cook for', () => {
    const partner: Person = { id: 'p-1', name: 'Kim', allergies: [], dislikes: [], portion: 'small_adult', mild: false };
    // Just you, a very large adult: one and a half servings.
    expect(planTable({ allergies: [], portion: 'xl_adult' }, [], [partner], 'me', 'me').servings).toBe(1.5);
    const both = planTable({ allergies: [], portion: 'xl_adult' }, [], [partner], 'everyone', 'me');
    expect(both.servings).toBe(2.3);
    expect(both.summary).toBe('1 smaller adult, 1 very large adult');
  });

  it('are in Spanish too', () => {
    setLanguage('es');
    expect(portionLabel('large_adult')).toBe('Adulto grande');
    expect(portionSummary(['xl_adult', 'xl_adult', 'small_adult'])).toBe('1 adulto pequeño, 2 adultos muy grandes');
  });

  it('are read back from the household, and unknown sizes are an adult', () => {
    expect(toMember({ user_id: 'u', display_name: 'A', allergies: [], portion: 'xl_adult' }).portion).toBe('xl_adult');
    expect(toMember({ user_id: 'u', display_name: 'A', allergies: [], portion: 'giant' }).portion).toBe('adult');
  });

  it('are a plain adult for a household database without them', () => {
    expect(legacyPortion('small_adult')).toBe('adult');
    expect(legacyPortion('large_adult')).toBe('adult');
    expect(legacyPortion('xl_adult')).toBe('adult');
    expect(legacyPortion('teen')).toBe('teen');
    expect(legacyPortion('small')).toBe('small');
  });
});

describe('uploading people before 0021_adult_portions has run', () => {
  /** A household database that only knows the first four sizes, like one that ran the old 0010. */
  function oldDatabase() {
    const sent: { portion: unknown }[][] = [];
    const sb = {
      from: () => ({
        upsert: async (rows: { portion: unknown }[]) => {
          sent.push(rows);
          const bad = rows.some((r) => !['adult', 'teen', 'child', 'small'].includes(String(r.portion)));
          return {
            error: bad
              ? { message: 'new row for relation "household_people" violates check constraint "household_people_portion_check"' }
              : null,
          };
        },
      }),
    } as unknown as SupabaseClient;
    return { sb, sent };
  }

  const row = (portion: string) => ({ id: `p-${portion}`, household_id: 'h', name: 'P', portion, updated_at: 'x' });

  it('sends adult sizes as "adult" and keeps the rest', async () => {
    const { sb, sent } = oldDatabase();
    await supabaseRemote(sb).upsert('household_people', [row('xl_adult'), row('child'), row('small_adult')]);
    expect(sent).toHaveLength(2);
    expect(sent[1].map((r) => r.portion)).toEqual(['adult', 'child', 'adult']);
  });

  it('still reports other errors', async () => {
    const sb = {
      from: () => ({ upsert: async () => ({ error: { message: 'new row violates row-level security policy' } }) }),
    } as unknown as SupabaseClient;
    await expect(supabaseRemote(sb).upsert('household_people', [row('adult')])).rejects.toThrow(/row-level security/);
  });
});
