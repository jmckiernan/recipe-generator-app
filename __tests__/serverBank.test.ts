// server/bank.ts: AI recipes saved to the recipe bank as drafts.

import { draftId, saveToBank, toDraft, type AiRecipe } from '../server/bank';

const ai = (over: Partial<AiRecipe> = {}): AiRecipe => ({
  title: 'Crispy Gnocchi & Peas',
  minutes: 22.4,
  kind: 'recipe',
  cuisine: 'Italian ',
  tags: ['dinner', ''],
  ingredients: [
    { name: ' Gnocchi ', use: 'all', optional: false, amount: '1 lb' },
    { name: 'peas', use: 'half', optional: false, amount: ' ' },
    { name: 'parmesan', use: 'some', optional: true },
  ],
  steps: ['Crisp the gnocchi.', ' ', 'Add peas and parmesan.'],
  servings: 2,
  ...over,
});

const env = { SUPABASE_URL: 'https://example.supabase.co/', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };

function fakeFetch(status = 201) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(status < 300 ? null : 'nope', { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('saving AI recipes to the bank', () => {
  it('makes a clean draft with no personal "why" line', () => {
    const d = toDraft({ ...ai(), why: 'You have gnocchi expiring tomorrow' } as AiRecipe)!;
    expect(d).toEqual({
      id: 'ai-crispy-gnocchi-peas',
      status: 'draft',
      origin: 'ai-request',
      recipe: {
        title: 'Crispy Gnocchi & Peas',
        kind: 'recipe',
        minutes: 22,
        servings: 2,
        cuisine: 'Italian',
        tags: ['dinner'],
        ingredients: [
          { name: 'gnocchi', use: 'all', optional: false, amount: '1 lb' },
          { name: 'peas', use: 'half', optional: false },
          { name: 'parmesan', use: 'some', optional: true },
        ],
        steps: ['Crisp the gnocchi.', 'Add peas and parmesan.'],
      },
    });
    expect(JSON.stringify(d)).not.toMatch(/expiring/);
  });

  it('makes ids that fit the bank id rule, and skips recipes it cannot keep', () => {
    const rule = /^[a-z0-9][a-z0-9-]{1,79}$/;
    for (const t of ['Crème brûlée', 'A'.repeat(200), 'Pad thai (vegan!)']) expect(draftId(t)).toMatch(rule);
    expect(draftId('!!')).toBe('');
    expect(toDraft(ai({ title: '?' }))).toBeNull();
    expect(toDraft(ai({ steps: [' '] }))).toBeNull();
    expect(toDraft(ai({ minutes: 0 }))).toBeNull();
  });

  it('is off without a service-role key', async () => {
    const { f, calls } = fakeFetch();
    expect(await saveToBank([ai()], { SUPABASE_URL: env.SUPABASE_URL }, f)).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('uses SUPABASE_SECRET_KEY, the key daily limits already use, before the older name', async () => {
    const { f, calls } = fakeFetch();
    const both = { ...env, SUPABASE_SECRET_KEY: 'secret-key' };
    expect(await saveToBank([ai()], both, f)).toBe(1);
    expect((calls[0].init.headers as Record<string, string>).apikey).toBe('secret-key');
    const only = { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_SECRET_KEY: 'secret-key' };
    expect(await saveToBank([ai()], only, f)).toBe(1);
  });

  it('sends one insert that leaves existing dishes alone', async () => {
    const { f, calls } = fakeFetch();
    expect(await saveToBank([ai(), ai({ title: 'crispy gnocchi peas' }), ai({ title: 'Tomato soup' })], env, f)).toBe(2);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://example.supabase.co/rest/v1/recipe_bank?on_conflict=id');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.prefer).toContain('resolution=ignore-duplicates');
    expect(headers.apikey).toBe('service-key');
    expect(headers.authorization).toBeUndefined();
    const body = JSON.parse(String(calls[0].init.body)) as { id: string }[];
    expect(body.map((r) => r.id)).toEqual(['ai-crispy-gnocchi-peas', 'ai-tomato-soup']);
  });

  it('never throws: a failed save is logged and the answer still goes out', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await saveToBank([ai()], env, fakeFetch(500).f)).toBe(0);
    const throwing = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await saveToBank([ai()], env, throwing)).toBe(0);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
