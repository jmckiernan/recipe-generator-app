// Add food by photo (server route + parsing the AI's reply) and by voice.
// No real AI calls: the Anthropic client is replaced with one that returns fixture replies.

import { cleanPhotoItems, entryRows, homeFor, photoRows, qtyFromAmount, rowsToNewFoods } from '../src/domain/foodReview';
import { cleanSpoken, voiceEntries } from '../src/domain/voiceAdd';
import { aiRequestsLeft } from '../src/domain/quota';
import { daysUntil } from '../src/domain/shelfLife';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { nodeDb } from './support/nodeDb';
import type { Meter, Quota } from '../server/limits';

const mockParse = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  class FakeAnthropic {
    static APIError = actual.APIError;
    static APIConnectionTimeoutError = actual.APIConnectionTimeoutError;
    static RateLimitError = actual.RateLimitError;
    static AuthenticationError = actual.AuthenticationError;
    beta = { messages: { parse: (...args: unknown[]) => mockParse(...args) } };
  }
  return { __esModule: true, ...actual, default: FakeAnthropic };
});

// Imported after the mock so the server uses the fake client.
import Anthropic from '@anthropic-ai/sdk';
import { BODY_LIMIT, FoodPhotoSchema, handleApi, ROUTES } from '../server/core';

// ---------- Fixture replies ----------

const FRIDGE_REPLY = {
  items: [
    { name: 'Eggs', count: 12, amount: '', location: 'fridge' },
    { name: 'milk', count: 1, amount: 'half full', location: 'fridge' },
    { name: 'Red Peppers', count: 2, amount: '', location: 'fridge' },
    { name: 'red pepper', count: 1, amount: '', location: 'unknown' },
    { name: 'frozen peas', count: 1, amount: 'nearly empty', location: 'freezer' },
    { name: 'ground beef', count: 1, amount: 'about 1 lb', location: 'unknown' },
    { name: '   ', count: 3, amount: '', location: 'pantry' },
  ],
};

const IMAGE = { imageBase64: 'x'.repeat(200), mediaType: 'image/jpeg' };

function fakeMeter(over: Partial<Quota> = {}) {
  const calls: string[] = [];
  const meter: Meter = {
    async take(kind) {
      calls.push(`take:${kind}`);
      return { allowed: true, plan: 'free', kind, used: 4, limit: 20, ...over };
    },
    async refund(kind) {
      calls.push(`refund:${kind}`);
    },
    async peek() {
      return undefined;
    },
  };
  return { meter, calls };
}

beforeAll(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
});
beforeEach(() => mockParse.mockReset());

describe('food-photo route', () => {
  it('is a request kind next to receipt, with an upload limit', () => {
    expect(ROUTES).toContain('food-photo');
    expect(BODY_LIMIT['food-photo']).toBeGreaterThan(1_000_000);
  });

  it('sends the photo with the server-side prompt and returns the items plus what is left today', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: FRIDGE_REPLY });
    const { meter, calls } = fakeMeter();
    const out = await handleApi('food-photo', IMAGE, { meter });
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ ...FRIDGE_REPLY, quota: expect.objectContaining({ used: 4, limit: 20 }) });
    expect(calls).toEqual(['take:ai']);
    const req = mockParse.mock.calls[0][0];
    expect(req.system).toMatch(/fridge shelf/);
    expect(req.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: IMAGE.imageBase64 } });
  });

  it('counts as one AI request and refuses when the daily limit is used up', async () => {
    const { meter, calls } = fakeMeter({ allowed: false, used: 20, limit: 20 });
    const out = await handleApi('food-photo', IMAGE, { meter });
    expect(out.status).toBe(429);
    expect((out.body as { error: string }).error).toMatch(/AI requests for today/);
    expect(mockParse).not.toHaveBeenCalled();
    expect(calls).toEqual(['take:ai']);
  });

  it('rejects a reply that does not fit the shape; the request still counts, since the AI answered', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: { items: [{ name: 'milk', count: 'one' }] } });
    const { meter, calls } = fakeMeter();
    const out = await handleApi('food-photo', IMAGE, { meter });
    expect(out.status).toBe(502);
    expect(calls).toEqual(['take:ai']);
  });

  it('gives the request back when the AI service turns the call away', async () => {
    mockParse.mockRejectedValue(new Anthropic.APIError(529, undefined, 'Overloaded', undefined));
    const { meter, calls } = fakeMeter();
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const out = await handleApi('food-photo', IMAGE, { meter });
    errors.mockRestore();
    expect(out.status).toBe(502);
    expect(calls).toEqual(['take:ai', 'refund:ai']);
  });

  it('handles a refusal and a missing reply', async () => {
    mockParse.mockResolvedValueOnce({ stop_reason: 'refusal', parsed_output: null });
    expect((await handleApi('food-photo', IMAGE)).status).toBe(422);
    mockParse.mockResolvedValueOnce({ stop_reason: 'max_tokens', parsed_output: null });
    expect((await handleApi('food-photo', IMAGE)).status).toBe(502);
  });

  it('rejects a bad request without calling the AI', async () => {
    const out = await handleApi('food-photo', { imageBase64: 'short', mediaType: 'image/gif' });
    expect(out.status).toBe(400);
    expect(mockParse).not.toHaveBeenCalled();
  });

  it('the reply schema accepts the fixture and rejects unknown places', () => {
    expect(FoodPhotoSchema.safeParse(FRIDGE_REPLY).success).toBe(true);
    expect(FoodPhotoSchema.safeParse({ items: [{ name: 'a', count: 1, amount: '', location: 'garage' }] }).success).toBe(false);
  });
});

describe('cleaning the photo reply in the app', () => {
  it('normalizes names, merges duplicates and drops blanks', () => {
    const items = cleanPhotoItems(FRIDGE_REPLY);
    expect(items.map((i) => i.name)).toEqual(['egg', 'milk', 'red pepper', 'frozen pea', 'ground beef']);
    expect(items.find((i) => i.name === 'red pepper')).toEqual({ name: 'red pepper', count: 3, amount: '', location: 'fridge' });
    expect(items.find((i) => i.name === 'ground beef')?.location).toBeUndefined();
  });

  it('keeps counts sensible', () => {
    const items = cleanPhotoItems({ items: [{ name: 'rice', count: 0, amount: '', location: 'pantry' }, { name: 'egg', count: 500, amount: '', location: 'fridge' }] });
    expect(items.map((i) => i.count)).toEqual([1, 99]);
  });

  it('names half and half the same however the carton spells it', () => {
    const items = cleanPhotoItems({
      items: [
        { name: 'Half & Half', count: 1, amount: '', location: 'fridge' },
        { name: 'half-and-half', count: 1, amount: '', location: 'fridge' },
      ],
    });
    expect(items).toEqual([{ name: 'half and half', count: 2, amount: '', location: 'fridge' }]);
  });

  it('throws on a malformed reply instead of half-reading it', () => {
    expect(() => cleanPhotoItems({ items: [{ name: 'milk' }] })).toThrow(/unexpected/);
    expect(() => cleanPhotoItems('<html>')).toThrow();
    expect(() => cleanPhotoItems({})).toThrow();
  });

  it('review rows fill in the usual place when the photo did not show one', () => {
    const rows = photoRows(cleanPhotoItems(FRIDGE_REPLY));
    expect(rows.every((r) => r.keep)).toBe(true);
    expect(rows.find((r) => r.name === 'frozen pea')?.location).toBe('freezer');
    expect(rows.find((r) => r.name === 'ground beef')?.location).toBe(homeFor('ground beef'));
    expect(homeFor('rice')).toBe('pantry');
  });
});

describe('review → foods to add', () => {
  it('adds only ticked rows, with edited names, amounts and places', () => {
    const rows = photoRows(cleanPhotoItems(FRIDGE_REPLY));
    rows[0].keep = false; // egg
    rows[1].location = 'pantry'; // milk, edited
    rows[2].name = 'Bell Peppers'; // renamed
    const foods = rowsToNewFoods(rows);
    expect(foods.map((f) => f.name)).toEqual(['milk', 'bell pepper', 'frozen pea', 'ground beef']);
    expect(foods[0]).toEqual({ name: 'milk', count: 1, qtyLevel: 'half', location: 'pantry', size: undefined });
    expect(foods.find((f) => f.name === 'frozen pea')?.qtyLevel).toBe('little');
    expect(foods.find((f) => f.name === 'ground beef')).toMatchObject({ qtyLevel: 'full', size: 'about 1 lb' });
  });

  it('drops rows whose name was cleared', () => {
    const rows = photoRows([{ name: 'milk', count: 1, amount: '' }]);
    rows[0].name = '  ';
    expect(rowsToNewFoods(rows)).toEqual([]);
  });

  it('reads rough amounts', () => {
    expect(qtyFromAmount('half full')).toBe('half');
    expect(qtyFromAmount('1/2 bag')).toBe('half');
    expect(qtyFromAmount('nearly empty')).toBe('little');
    expect(qtyFromAmount('a little')).toBe('little');
    expect(qtyFromAmount('')).toBe('full');
    expect(qtyFromAmount('2 lb')).toBe('full');
  });
});

describe('voice add', () => {
  it('reads the example sentence', () => {
    const e = voiceEntries('I just bought chicken, two peppers and rice');
    expect(e).toEqual([
      { name: 'chicken', count: 1, qtyLevel: 'full' },
      { name: 'pepper', count: 2, qtyLevel: 'full' },
      { name: 'rice', count: 1, qtyLevel: 'full' },
    ]);
  });

  it('copes with speech without commas, fillers and sentences', () => {
    expect(voiceEntries('Um I got a dozen eggs and half a bag of spinach. We also picked up milk please').map((x) => [x.name, x.count, x.qtyLevel])).toEqual([
      ['egg', 12, 'full'],
      ['spinach', 1, 'half'],
      ['milk', 1, 'full'],
    ]);
  });

  it('notices where something goes', () => {
    const e = voiceEntries('ice cream in the freezer and pasta for the pantry');
    expect(e).toEqual([
      { name: 'ice cream', count: 1, qtyLevel: 'full', location: 'freezer' },
      { name: 'pasta', count: 1, qtyLevel: 'full', location: 'pantry' },
    ]);
    const rows = entryRows(e);
    expect(rows.map((r) => r.location)).toEqual(['freezer', 'pantry']);
  });

  it('puts frozen food in the freezer unless a place was said', () => {
    const rows = entryRows(voiceEntries('frozen peas, milk and frozen corn in the fridge'));
    expect(rows.map((r) => [r.name, r.location])).toEqual([
      ['frozen pea', 'freezer'],
      ['milk', 'fridge'],
      ['frozen corn', 'fridge'],
    ]);
  });

  it('keeps "frozen" said after a food with that food, and puts fries and sides in the freezer', () => {
    const rows = entryRows(voiceEntries('tater tots, onion rings and chicken thighs, frozen'));
    expect(rows.map((r) => [r.name, r.location])).toEqual([
      ['tater tot', 'freezer'],
      ['onion ring', 'freezer'],
      ['frozen chicken thigh', 'freezer'],
    ]);
    expect(entryRows(voiceEntries('salmon, previously frozen')).map((r) => [r.name, r.location])).toEqual([['salmon previously frozen', 'fridge']]);
    // "Frozen" alone names no food.
    expect(voiceEntries('frozen')).toEqual([]);
  });

  it('keeps "thawed" said after a food with that food, as its note, and puts it in the fridge', () => {
    expect(voiceEntries('ground beef, thawed')).toEqual([{ name: 'ground beef', count: 1, qtyLevel: 'full', location: 'fridge', notes: 'thawed' }]);
    const heard = (text: string) => voiceEntries(text).map((e) => [e.name, e.location, e.notes]);
    expect(heard('ground beef, thawed, and milk')).toEqual([
      ['ground beef', 'fridge', 'thawed'],
      ['milk', undefined, undefined],
    ]);
    // Said before the food, or with it.
    expect(heard('thawed, ground beef')).toEqual([['ground beef', 'fridge', 'thawed']]);
    expect(heard('thawed ground beef')).toEqual([['ground beef', 'fridge', 'thawed']]);
    expect(heard('chicken, defrosted')).toEqual([['chicken', 'fridge', 'defrosted']]);
    expect(heard('two chicken breasts, thawed out')).toEqual([['chicken breast', 'fridge', 'thawed out']]);
    expect(heard('salmon thawing in the fridge')).toEqual([['salmon', 'fridge', 'thawing']]);
    // Spanish.
    expect(heard('compré carne molida, descongelada')).toEqual([['carne molida', 'fridge', 'descongelada']]);
    expect(heard('pollo descongelado y leche')).toEqual([
      ['pollo', 'fridge', 'descongelado'],
      ['leche', undefined, undefined],
    ]);
    // A thaw word alone names no food.
    expect(voiceEntries('thawed')).toEqual([]);
  });

  it('puts thawed food in the fridge even when it was bought frozen, unless a place was said', () => {
    const rows = (text: string) => entryRows(voiceEntries(text)).map((r) => [r.name, r.location]);
    expect(rows('frozen chicken, thawed')).toEqual([['frozen chicken', 'fridge']]);
    expect(rows('chicken thighs, frozen, thawed')).toEqual([['frozen chicken thigh', 'fridge']]);
    // Usually in the freezer, as a frozen meal, though the name doesn't say frozen.
    expect(homeFor('pot pie')).toBe('freezer');
    expect(rows('pot pie, thawed')).toEqual([['pot pie', 'fridge']]);
    expect(rows('ground beef, thawed, in the freezer')).toEqual([['ground beef', 'freezer']]);
  });

  it('keeps a place said after a comma with its food', () => {
    expect(voiceEntries('ice cream, in the freezer')).toEqual([{ name: 'ice cream', count: 1, qtyLevel: 'full', location: 'freezer' }]);
    expect(voiceEntries('pollo, descongelado, en el refri')).toEqual([
      { name: 'pollo', count: 1, qtyLevel: 'full', location: 'fridge', notes: 'descongelado' },
    ]);
    // A place alone names no food.
    expect(voiceEntries('in the freezer')).toEqual([]);
  });

  it('adds spoken thawed food with its note, and fridge days', async () => {
    const rows = entryRows(voiceEntries('ground beef, thawed, and milk'));
    expect(rows.map((r) => r.notes)).toEqual(['thawed', undefined]);
    const foods = rowsToNewFoods(rows);
    expect(foods[0]).toEqual({ name: 'ground beef', count: 1, qtyLevel: 'full', location: 'fridge', notes: 'thawed' });
    // Saved the way the review step saves.
    const db = nodeDb();
    await migrate(db);
    for (const f of foods) await repo.addItem(db, f);
    const items = await repo.listItems(db);
    expect(items.map((i) => i.name).sort()).toEqual(['ground beef', 'milk']);
    const beef = items.find((i) => i.name === 'ground beef')!;
    expect(beef).toMatchObject({ location: 'fridge', group: 'beef_pork', notes: 'thawed' });
    expect(daysUntil(beef.expiresAt)).toBe(3);
    expect(items.find((i) => i.name === 'milk')?.notes).toBeUndefined();
  });

  it('gives review rows the usual place and amount words', () => {
    const rows = entryRows(voiceEntries('half a carton of milk and some rice'));
    expect(rows[0]).toMatchObject({ name: 'milk', amount: 'half', location: homeFor('milk'), keep: true });
    expect(rowsToNewFoods(rows)[0]).toMatchObject({ name: 'milk', qtyLevel: 'half' });
  });

  it('finds nothing in filler alone', () => {
    expect(voiceEntries('um okay so')).toEqual([]);
    expect(cleanSpoken('I just bought. Thanks!')).toBe('');
  });

  it('leaves food words that contain filler words alone', () => {
    expect(voiceEntries('soy sauce and okra').map((x) => x.name)).toEqual(['soy sauce', 'okra']);
  });

  it('hears half and half as one food', () => {
    expect(voiceEntries('I just bought half and half and eggs')).toEqual([
      { name: 'half and half', count: 1, qtyLevel: 'full' },
      { name: 'egg', count: 1, qtyLevel: 'full' },
    ]);
    expect(voiceEntries('We got half & half, coffee and milk').map((x) => x.name)).toEqual(['half and half', 'coffee', 'milk']);
    expect(voiceEntries('half-and-half in the fridge')).toEqual([{ name: 'half and half', count: 1, qtyLevel: 'full', location: 'fridge' }]);
    // Milk & cream, so its review row puts it in the fridge.
    expect(entryRows(voiceEntries('add half and half'))[0]).toMatchObject({ name: 'half and half', location: 'fridge' });
  });

  it('hears other foods with "and" in their names as one food', () => {
    expect(voiceEntries('I bought mac and cheese and milk')).toEqual([
      { name: 'mac and cheese', count: 1, qtyLevel: 'full' },
      { name: 'milk', count: 1, qtyLevel: 'full' },
    ]);
    expect(voiceEntries('we got salt and vinegar chips and eggs').map((x) => x.name)).toEqual(['salt and vinegar chip', 'egg']);
    expect(voiceEntries('mac-and-cheese in the pantry')).toEqual([{ name: 'mac and cheese', count: 1, qtyLevel: 'full', location: 'pantry' }]);
    // Chips, so their review row puts them in the pantry.
    expect(entryRows(voiceEntries('add sour cream and onion chips'))[0]).toMatchObject({ name: 'sour cream and onion chip', location: 'pantry' });
    // Still two foods.
    expect(voiceEntries('I got salt and pepper').map((x) => x.name)).toEqual(['salt', 'pepper']);
  });

  it('hears a half gallon as the size, not half of one', () => {
    expect(voiceEntries('I bought a half gallon of milk and eggs')).toEqual([
      { name: 'milk', count: 1, qtyLevel: 'full', size: 'half gallon' },
      { name: 'egg', count: 1, qtyLevel: 'full' },
    ]);
    expect(voiceEntries('half gallon of half and half in the fridge')).toEqual([
      { name: 'half and half', count: 1, qtyLevel: 'full', size: 'half gallon', location: 'fridge' },
    ]);
  });
});

describe('N AI requests left today', () => {
  it('says what is left, or nothing when the server is not counting', () => {
    expect(aiRequestsLeft({ used: 4, limit: 20 })).toBe('16 of 20 AI requests left today.');
    expect(aiRequestsLeft({ used: 20, limit: 20 })).toMatch(/No AI requests left/);
    expect(aiRequestsLeft({ used: 0, limit: 0 })).toBeUndefined();
    expect(aiRequestsLeft(undefined)).toBeUndefined();
  });
});
