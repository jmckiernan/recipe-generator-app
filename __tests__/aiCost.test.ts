// What AI requests cost (server/aiCost.ts), which model each feature uses
// (server/aiModels.ts), and that every AI request is recorded once.
// No real AI calls: the Anthropic client is replaced with a fake.

import {
  aiCallRow,
  AiTally,
  consoleLedger,
  emptyUsage,
  MODEL_PRICES,
  supabaseAiLedger,
  usageOf,
  WEB_SEARCH_USD,
  type AiCallRecord,
  type AiLedger,
} from '../server/aiCost';
import { aiModelFor, DEFAULT_MODEL, fallbackParams } from '../server/aiModels';

const mockParse = jest.fn();
const mockCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  class FakeAnthropic {
    static APIError = actual.APIError;
    static APIConnectionTimeoutError = actual.APIConnectionTimeoutError;
    static RateLimitError = actual.RateLimitError;
    static AuthenticationError = actual.AuthenticationError;
    static BadRequestError = actual.BadRequestError;
    beta = { messages: { parse: (...args: unknown[]) => mockParse(...args), create: (...args: unknown[]) => mockCreate(...args) } };
  }
  return { __esModule: true, ...actual, default: FakeAnthropic };
});

// Imported after the mock so the server uses the fake client.
import Anthropic, { APIConnectionError } from '@anthropic-ai/sdk';
import { handleApi } from '../server/core';
import type { Meter, QuotaKind } from '../server/limits';

const M = 1_000_000;

describe('usageOf: dollars for one Claude answer', () => {
  test('Claude Haiku 5.5 at $0.10 / $0.50 per million tokens', () => {
    const u = usageOf({ model: 'claude-haiku-5-5', usage: { input_tokens: 3000, output_tokens: 2000 } }, 'claude-haiku-5-5');
    expect(u.costUsd).toBeCloseTo((3000 * 0.1 + 2000 * 0.5) / M, 12); // $0.0013
    expect(u).toMatchObject({ models: ['claude-haiku-5-5'], inputTokens: 3000, outputTokens: 2000, calls: 1, failedCalls: 0, unpriced: false });
  });

  test('the same answer on Sonnet 5.5 and Opus 5.5 costs 20x and 40x as much', () => {
    const usage = { input_tokens: 3000, output_tokens: 2000 };
    const haiku = usageOf({ usage }, 'claude-haiku-5-5').costUsd;
    expect(usageOf({ usage }, 'claude-sonnet-5-5').costUsd / haiku).toBeCloseTo(20, 9);
    expect(usageOf({ usage }, 'claude-opus-5-5').costUsd / haiku).toBeCloseTo(40, 9);
  });

  test('Haiku prompts over 100K tokens use the higher rate card', () => {
    const u = usageOf({ usage: { input_tokens: 120_000, output_tokens: 1000 } }, 'claude-haiku-5-5');
    expect(u.costUsd).toBeCloseTo((120_000 * 0.5 + 1000 * 2.5) / M, 12);
    // Cached tokens count toward the prompt length.
    const cached = usageOf({ usage: { input_tokens: 50_000, cache_read_input_tokens: 60_000, output_tokens: 0 } }, 'claude-haiku-5-5');
    expect(cached.costUsd).toBeCloseTo((50_000 * 0.5 + 60_000 * 0.05) / M, 12);
  });

  test('cache reads and 5-minute / 1-hour cache writes', () => {
    const u = usageOf(
      {
        usage: {
          input_tokens: 100,
          output_tokens: 10,
          cache_read_input_tokens: 2000,
          cache_creation_input_tokens: 3000,
          cache_creation: { ephemeral_5m_input_tokens: 2000, ephemeral_1h_input_tokens: 1000 },
        },
      },
      'claude-sonnet-5-5',
    );
    expect(u.costUsd).toBeCloseTo((100 * 2 + 10 * 10 + 2000 * 0.1 + 2000 * 2.5 + 1000 * 4) / M, 12);
    expect(u.cacheReadTokens).toBe(2000);
    expect(u.cacheWriteTokens).toBe(3000);
  });

  test('web searches add 1¢ each, whatever the model', () => {
    const u = usageOf({ usage: { input_tokens: 0, output_tokens: 0, server_tool_use: { web_search_requests: 3 } } }, 'claude-haiku-5-5');
    expect(WEB_SEARCH_USD).toBe(0.01);
    expect(u.costUsd).toBeCloseTo(0.03, 12);
    expect(u.webSearches).toBe(3);
  });

  test('with iterations (a fallback ran), each attempt is billed at its own model', () => {
    const u = usageOf(
      {
        model: 'claude-opus-4-8',
        // Top-level counts cover only the answer that came back; iterations are the bill.
        usage: {
          input_tokens: 500,
          output_tokens: 300,
          iterations: [
            { type: 'message', model: 'claude-sonnet-5-5', input_tokens: 400, output_tokens: 50 },
            { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 500, output_tokens: 300 },
          ] as never,
        },
      },
      'claude-sonnet-5-5',
    );
    expect(u.models).toEqual(['claude-sonnet-5-5', 'claude-opus-4-8']);
    expect(u.costUsd).toBeCloseTo((400 * 2 + 50 * 10 + 500 * 5 + 300 * 25) / M, 12);
    expect(u.inputTokens).toBe(900);
  });

  test('an iteration without a model is billed at the model that answered', () => {
    const u = usageOf(
      { model: 'claude-haiku-5-5', usage: { input_tokens: 0, output_tokens: 0, iterations: [{ model: null, input_tokens: 1000, output_tokens: 1000 }] } },
      'claude-sonnet-5-5',
    );
    expect(u.models).toEqual(['claude-haiku-5-5']);
    expect(u.costUsd).toBeCloseTo((1000 * 0.1 + 1000 * 0.5) / M, 12);
  });

  test('an unknown model is priced high and flagged, never as free', () => {
    const u = usageOf({ model: 'claude-future-9', usage: { input_tokens: 1000, output_tokens: 1000 } }, 'claude-haiku-5-5');
    expect(u.unpriced).toBe(true);
    expect(u.costUsd).toBeCloseTo((1000 * 5 + 1000 * 25) / M, 12);
  });

  test('an answer without usage still counts as a call', () => {
    expect(usageOf({}, 'claude-haiku-5-5')).toEqual({ ...emptyUsage(), models: ['claude-haiku-5-5'], calls: 1 });
  });

  test('every model in the price table has all its rates', () => {
    for (const [model, p] of Object.entries(MODEL_PRICES)) {
      for (const k of ['input', 'output', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h'] as const) {
        expect([model, k, p[k] > 0]).toEqual([model, k, true]);
      }
    }
  });
});

describe('AiTally: one app request, any number of Claude calls', () => {
  const answer = (input: number, output: number, searches = 0) => ({
    model: 'claude-haiku-5-5',
    usage: { input_tokens: input, output_tokens: output, server_tool_use: { web_search_requests: searches } },
  });

  test('adds up every call and counts the ones that threw', async () => {
    const t = new AiTally();
    expect(t.summary()).toBeNull();
    await t.track('claude-haiku-5-5', Promise.resolve(answer(1000, 500, 2)));
    await t.track('claude-haiku-5-5', Promise.resolve(answer(4000, 800)));
    await expect(t.track('claude-haiku-5-5', Promise.reject(new Error('timeout')))).rejects.toThrow('timeout');
    const s = t.summary()!;
    expect(s).toMatchObject({ calls: 2, failedCalls: 1, inputTokens: 5000, outputTokens: 1300, webSearches: 2, models: ['claude-haiku-5-5'] });
    expect(s.costUsd).toBeCloseTo((5000 * 0.1 + 1300 * 0.5) / M + 0.02, 12);
  });

  test('a call that only failed is still worth recording', async () => {
    const t = new AiTally();
    await expect(t.track('claude-sonnet-5-5', Promise.reject(new Error('x')))).rejects.toThrow();
    expect(t.summary()).toMatchObject({ calls: 0, failedCalls: 1, models: ['claude-sonnet-5-5'], costUsd: 0 });
  });
});

describe('where the cost goes', () => {
  const record: AiCallRecord = {
    route: 'find-recipes',
    status: 200,
    durationMs: 8123.4,
    usage: { ...emptyUsage(), models: ['claude-haiku-5-5'], inputTokens: 21_000, outputTokens: 900, webSearches: 3, costUsd: 0.032550000001, calls: 2 },
  };

  test('the ai_calls row', () => {
    expect(aiCallRow('user-1', record)).toEqual({
      user_id: 'user-1',
      route: 'find-recipes',
      models: 'claude-haiku-5-5',
      status: 200,
      calls: 2,
      failed_calls: 0,
      input_tokens: 21_000,
      output_tokens: 900,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      web_searches: 3,
      cost_usd: 0.03255,
      duration_ms: 8123,
    });
  });

  test('Supabase ledger: one insert with the secret key, never throws', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const ok = (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init! });
      return new Response(null, { status: 201 });
    }) as typeof fetch;
    await supabaseAiLedger('https://p.supabase.co/', 'sb_secret_x', 'user-1', ok).record(record);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://p.supabase.co/rest/v1/ai_calls');
    expect(calls[0].init.method).toBe('POST');
    expect(new Headers(calls[0].init.headers).get('apikey')).toBe('sb_secret_x');
    expect(JSON.parse(String(calls[0].init.body))).toEqual(aiCallRow('user-1', record));

    // Table not there yet: one warning, then quiet. A network error: logged, not thrown.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const missing = (async () => Response.json({ code: 'PGRST205' }, { status: 404 })) as typeof fetch;
    await supabaseAiLedger('https://p.supabase.co', 'k', 'u', missing).record(record);
    await supabaseAiLedger('https://p.supabase.co', 'k', 'u', missing).record(record);
    expect(warn).toHaveBeenCalledTimes(1);
    const down = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    await expect(supabaseAiLedger('https://p.supabase.co', 'k', 'u', down).record(record)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });

  test('console ledger: one readable line', async () => {
    const lines: string[] = [];
    await consoleLedger((l) => lines.push(l)).record(record);
    expect(lines).toEqual(['[ai] find-recipes 200 claude-haiku-5-5 in=21000 out=900 searches=3 $0.032550 8123ms']);
  });
});

describe('which model each feature uses', () => {
  test('defaults: Haiku 5.5 everywhere; medium effort for recipes, low for reading', () => {
    expect(DEFAULT_MODEL).toBe('claude-haiku-5-5');
    expect(aiModelFor('recipes', {})).toEqual({ model: 'claude-haiku-5-5', effort: 'medium' });
    expect(aiModelFor('reading', {})).toEqual({ model: 'claude-haiku-5-5', effort: 'low' });
  });

  test('settings move a group to another model; a bigger model defaults to low effort', () => {
    expect(aiModelFor('recipes', { AI_MODEL_RECIPES: 'claude-sonnet-5-5' })).toEqual({ model: 'claude-sonnet-5-5', effort: 'low' });
    expect(aiModelFor('reading', { AI_MODEL_RECIPES: 'claude-sonnet-5-5' }).model).toBe('claude-haiku-5-5');
    // AI_MODEL sets both; the group setting wins over it.
    const env = { AI_MODEL: 'claude-sonnet-5-5', AI_MODEL_READING: 'claude-haiku-5-5' };
    expect(aiModelFor('recipes', env).model).toBe('claude-sonnet-5-5');
    expect(aiModelFor('reading', env).model).toBe('claude-haiku-5-5');
    expect(aiModelFor('recipes', { AI_EFFORT_RECIPES: 'High' }).effort).toBe('high');
  });

  test('a model the server can’t price, or a bad effort, is ignored with a warning', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(aiModelFor('recipes', { AI_MODEL_RECIPES: 'gpt-5' })).toEqual({ model: 'claude-haiku-5-5', effort: 'medium' });
    expect(aiModelFor('reading', { AI_EFFORT_READING: 'max' }).effort).toBe('low');
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test('server-side fallback only where the model has one', () => {
    expect(fallbackParams('claude-haiku-5-5')).toEqual({});
    expect(fallbackParams('claude-sonnet-5-5')).toEqual({ betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
  });
});

describe('handleApi records what each AI request cost', () => {
  const IMAGE = { imageBase64: 'x'.repeat(200), mediaType: 'image/jpeg' };
  const PHOTO_REPLY = { items: [{ name: 'milk', count: 1, amount: '', location: 'fridge' }] };

  function ledger() {
    const records: AiCallRecord[] = [];
    const l: AiLedger = { record: async (r) => void records.push(r) };
    return { l, records };
  }

  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
  });
  beforeEach(() => {
    mockParse.mockReset();
    mockCreate.mockReset();
    delete process.env.AI_MODEL_READING;
    delete process.env.AI_MODEL_RECIPES;
  });

  test('a food photo: Haiku at low effort, no fallback, one record with the real cost', async () => {
    mockParse.mockResolvedValue({
      parsed_output: PHOTO_REPLY,
      stop_reason: 'end_turn',
      model: 'claude-haiku-5-5',
      usage: { input_tokens: 3200, output_tokens: 900 },
    });
    const { l, records } = ledger();
    const out = await handleApi('food-photo', IMAGE, { ledger: l });
    expect(out.status).toBe(200);
    const params = mockParse.mock.calls[0][0];
    expect(params.model).toBe('claude-haiku-5-5');
    expect(params.output_config.effort).toBe('low');
    expect(params).not.toHaveProperty('fallbacks');
    expect(params).not.toHaveProperty('betas');
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ route: 'food-photo', status: 200, usage: { models: ['claude-haiku-5-5'], calls: 1 } });
    expect(records[0].usage.costUsd).toBeCloseTo((3200 * 0.1 + 900 * 0.5) / M, 12);
  });

  test('AI_MODEL_READING moves reading to Sonnet 5.5, with its fallback', async () => {
    process.env.AI_MODEL_READING = 'claude-sonnet-5-5';
    mockParse.mockResolvedValue({ parsed_output: PHOTO_REPLY, stop_reason: 'end_turn', model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 10 } });
    const { l, records } = ledger();
    await handleApi('food-photo', IMAGE, { ledger: l });
    expect(mockParse.mock.calls[0][0]).toMatchObject({ model: 'claude-sonnet-5-5', fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'] });
    expect(records[0].usage.models).toEqual(['claude-sonnet-5-5']);
  });

  test('a call that times out is recorded as failed, with the error status', async () => {
    mockParse.mockRejectedValue(new Anthropic.APIConnectionTimeoutError());
    const { l, records } = ledger();
    const out = await handleApi('food-photo', IMAGE, { ledger: l });
    expect(out.status).toBe(504);
    expect(records).toEqual([expect.objectContaining({ route: 'food-photo', status: 504, usage: expect.objectContaining({ calls: 0, failedCalls: 1 }) })]);
  });

  test('no record when no Claude call was made (bad request, or not an AI route)', async () => {
    const { l, records } = ledger();
    expect((await handleApi('food-photo', { imageBase64: 'short' }, { ledger: l })).status).toBe(400);
    expect((await handleApi('fetch-recipe', { url: 'not a url' }, { ledger: l })).status).toBe(400);
    expect(mockParse).not.toHaveBeenCalled();
    expect(records).toEqual([]);
  });

  test('finding recipes on your sites: every turn and web search is counted', async () => {
    mockCreate
      .mockResolvedValueOnce({
        stop_reason: 'pause_turn',
        model: 'claude-haiku-5-5',
        content: [],
        usage: { input_tokens: 8000, output_tokens: 300, server_tool_use: { web_search_requests: 2 } },
      })
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        model: 'claude-haiku-5-5',
        content: [
          {
            type: 'tool_use',
            id: 't1',
            name: 'report_recipes',
            input: { recipes: [{ title: 'Pasta', url: 'https://www.example.com/pasta', why: 'uses onion' }] },
          },
        ],
        usage: { input_tokens: 12_000, output_tokens: 400, server_tool_use: { web_search_requests: 1 } },
      });
    const { l, records } = ledger();
    const out = await handleApi('find-recipes', { sites: ['example.com'], ingredients: ['onion'], likes: [], allergies: [] }, { ledger: l });
    expect(out.status).toBe(200);
    const first = mockCreate.mock.calls[0][0];
    expect(first.model).toBe('claude-haiku-5-5');
    expect(first.output_config.effort).toBe('medium');
    expect(first.messages[0].content).toMatch(/^Today's date is \d{4}-\d{2}-\d{2}\./);
    expect(records).toHaveLength(1);
    expect(records[0].usage).toMatchObject({ calls: 2, webSearches: 3, inputTokens: 20_000, outputTokens: 700 });
    expect(records[0].usage.costUsd).toBeCloseTo((20_000 * 0.1 + 700 * 0.5) / M + 0.03, 12);
  });
});

describe('which allowance a request counts against', () => {
  const FIND = { sites: ['example.com'], ingredients: ['onion'], likes: [], allergies: [] };
  const ITEMS = { lines: ['milk, eggs'], today: '2026-12-15', groups: ['dairy: Dairy'] };
  const found = {
    stop_reason: 'tool_use',
    model: 'claude-haiku-5-5',
    content: [{ type: 'tool_use', id: 't1', name: 'report_recipes', input: { recipes: [{ title: 'Pasta', url: 'https://www.example.com/pasta', why: 'uses onion' }] } }],
    usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 1 } },
  };

  function fakeMeter(allowed = true) {
    const calls: string[] = [];
    const meter: Meter = {
      async take(kind: QuotaKind, n = 1) {
        calls.push(`take ${kind} ${n}`);
        return { allowed, plan: 'free', kind, used: allowed ? 1 : 2, limit: 2, period: kind === 'site_search' ? 'month' : 'day' };
      },
      async refund(kind: QuotaKind, n = 1) {
        calls.push(`refund ${kind} ${n}`);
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
  beforeEach(() => {
    mockParse.mockReset();
    mockCreate.mockReset();
  });

  it('searching your recipe sites uses the monthly site-search allowance, not AI requests', async () => {
    mockCreate.mockResolvedValueOnce(found);
    const { meter, calls } = fakeMeter();
    const out = await handleApi('find-recipes', FIND, { meter });
    expect(out.status).toBe(200);
    expect(calls).toEqual(['take site_search 1']);
  });

  it('when the month\'s site searches are used up, says so and calls nothing', async () => {
    const { meter, calls } = fakeMeter(false);
    const out = await handleApi('find-recipes', FIND, { meter });
    expect(out.status).toBe(429);
    expect((out.body as { error: string }).error).toBe("You've used your 2 free recipe-site searches for this month. They reset on the 1st (UTC).");
    expect(mockCreate).not.toHaveBeenCalled();
    expect(calls).toEqual(['take site_search 1']);
  });

  it('a site search the AI service turns away is given back', async () => {
    mockCreate.mockRejectedValue(new Anthropic.APIError(529, undefined, 'Overloaded', undefined));
    const { meter, calls } = fakeMeter();
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const out = await handleApi('find-recipes', FIND, { meter });
    errors.mockRestore();
    expect(out.status).toBe(502);
    expect(calls).toEqual(['take site_search 1', 'refund site_search 1']);
  });

  it('the AI service having trouble, or out of reach, says to try again', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockCreate.mockRejectedValueOnce(new Anthropic.APIError(529, undefined, 'Overloaded', undefined));
    const busy = await handleApi('find-recipes', FIND, { meter: fakeMeter().meter });
    mockCreate.mockRejectedValueOnce(new APIConnectionError({ message: 'Connection error.' }));
    const dropped = await handleApi('find-recipes', FIND, { meter: fakeMeter().meter });
    mockCreate.mockRejectedValueOnce(new APIConnectionError({ message: 'Connection error.' }));
    const spanish = await handleApi('find-recipes', { ...FIND, lang: 'es' }, { meter: fakeMeter().meter });
    errors.mockRestore();
    expect(busy).toEqual({ status: 502, body: { error: 'The AI is having trouble right now. Try again in a minute.' } });
    expect(dropped).toEqual({ status: 502, body: { error: 'Could not reach the AI. Try again.' } });
    expect(spanish).toEqual({ status: 502, body: { error: 'No se pudo conectar con la IA. Intenta de nuevo.' } });
  });

  it('a site search that runs out of time still counts: Claude may have done the work', async () => {
    mockCreate.mockRejectedValue(new Anthropic.APIConnectionTimeoutError());
    const { meter, calls } = fakeMeter();
    const out = await handleApi('find-recipes', FIND, { meter });
    expect(out.status).toBe(504);
    expect(calls).toEqual(['take site_search 1']);
  });

  it('a site search that never finishes still counts, and every turn is recorded', async () => {
    mockCreate.mockResolvedValue({
      stop_reason: 'pause_turn',
      model: 'claude-haiku-5-5',
      content: [],
      usage: { input_tokens: 8000, output_tokens: 300, server_tool_use: { web_search_requests: 1 } },
    });
    const { meter, calls } = fakeMeter();
    const records: AiCallRecord[] = [];
    const out = await handleApi('find-recipes', FIND, { meter, ledger: { record: async (r) => void records.push(r) } });
    expect(out.status).toBe(502);
    expect(calls).toEqual(['take site_search 1']);
    const turns = mockCreate.mock.calls.length;
    expect(turns).toBeGreaterThan(1);
    expect(records).toHaveLength(1);
    expect(records[0].usage).toMatchObject({ calls: turns, webSearches: turns });
    expect(records[0].usage.costUsd).toBeGreaterThan(0);
  });

  it('an answer cut off at max_tokens counts, with its real tokens and cost recorded', async () => {
    // What the SDK's parse() does with the answer: hand its text to the format's parse.
    mockParse.mockImplementation(async (params: { output_config: { format: { parse(text: string): unknown } } }) => ({
      stop_reason: 'max_tokens',
      model: 'claude-haiku-5-5',
      content: [],
      usage: { input_tokens: 1000, output_tokens: 8000 },
      parsed_output: params.output_config.format.parse('{"items": [{"name": "mi'),
    }));
    const { meter, calls } = fakeMeter();
    const records: AiCallRecord[] = [];
    const out = await handleApi('parse-items', ITEMS, { meter, ledger: { record: async (r) => void records.push(r) } });
    expect(out.status).toBe(502);
    expect(calls).toEqual(['take ai 1']);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: 502, usage: { calls: 1, failedCalls: 0, outputTokens: 8000 } });
    expect(records[0].usage.costUsd).toBeCloseTo((1000 * 0.1 + 8000 * 0.5) / M, 12);
  });

  it('a refused request counts: Claude answered it', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'refusal', model: 'claude-haiku-5-5', content: [], usage: { input_tokens: 500, output_tokens: 5 }, parsed_output: null });
    const { meter, calls } = fakeMeter();
    const out = await handleApi('parse-items', ITEMS, { meter });
    expect(out.status).toBeGreaterThanOrEqual(400);
    expect(calls).toEqual(['take ai 1']);
  });

  it('other AI features still use daily AI requests (a bad request gives it back)', async () => {
    const { meter, calls } = fakeMeter();
    const out = await handleApi('parse-items', {}, { meter });
    expect(out.status).toBe(400);
    expect(calls).toEqual(['take ai 1', 'refund ai 1']);
  });
});
