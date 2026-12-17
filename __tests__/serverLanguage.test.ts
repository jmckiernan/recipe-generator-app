// The AI server writes in the app's language, keeps Spanish answers out of the
// English recipe bank, keys the shared YouTube cache by language, and answers
// its own errors in Spanish.

import { langOf, localizeBody, localizeMessage } from '../server/language';
import { quotaMessage } from '../server/limits';

describe('server language', () => {
  test('lang comes from the request body', () => {
    expect(langOf({ lang: 'es' })).toBe('es');
    expect(langOf({ lang: 'en' })).toBe('en');
    expect(langOf({ lang: 'fr' })).toBe('en');
    expect(langOf(null)).toBe('en');
  });
  test('errors in Spanish', () => {
    expect(localizeMessage('Could not read this image.', 'es')).toBe('No se pudo leer esta imagen.');
    expect(localizeMessage('Could not read this image.', 'en')).toBe('Could not read this image.');
    expect(localizeMessage('AI error 529', 'es')).toBe('Error de la IA 529');
    expect(localizeMessage('something new', 'es')).toBe('something new');
    expect(localizeBody({ error: 'Internal error', status: 500 }, 'es')).toEqual({ error: 'Error interno', status: 500 });
    expect(localizeBody({ recipes: [] }, 'es')).toEqual({ recipes: [] });
  });
  test('quota messages in Spanish', () => {
    const q = { kind: 'ai', plan: 'free', limit: 10, used: 10, allowed: false } as unknown as Parameters<typeof quotaMessage>[0];
    expect(localizeMessage(quotaMessage(q), 'es')).toBe('Ya usaste tus 10 solicitudes de IA gratis de hoy. Se renuevan a la medianoche (UTC).');
    const yt = { ...q, kind: 'youtube_search' } as typeof q;
    expect(localizeMessage(quotaMessage(yt), 'es')).toMatch(/^Ya usaste tus 10 búsquedas de YouTube gratis/);
    expect(localizeMessage(quotaMessage({ ...yt, used: 8 } as typeof q, 4), 'es')).toMatch(/^Esta búsqueda necesita 4 búsquedas/);
  });
  test('site searches are per month, and Family allowances are the household\'s', () => {
    const site = { kind: 'site_search', plan: 'free', limit: 2, used: 2, allowed: false, period: 'month' } as Parameters<typeof quotaMessage>[0];
    expect(quotaMessage(site)).toBe("You've used your 2 free recipe-site searches for this month. They reset on the 1st (UTC).");
    expect(localizeMessage(quotaMessage(site), 'es')).toBe('Ya usaste tus 2 búsquedas en sitios de recetas gratis de este mes. Se renuevan el día 1 (UTC).');
    expect(quotaMessage({ ...site, plan: 'paid', limit: 10 })).toBe("You've used your 10 recipe-site searches for this month. They reset on the 1st (UTC).");
    const fam = { ...site, plan: 'family' as const, limit: 15, shared: true };
    expect(quotaMessage(fam)).toBe('Your household has used its 15 shared recipe-site searches for this month. They reset on the 1st (UTC).');
    expect(localizeMessage(quotaMessage(fam), 'es')).toBe('Tu hogar ya usó sus 15 búsquedas en sitios de recetas compartidas de este mes. Se renuevan el día 1 (UTC).');
    const ai = { ...fam, kind: 'ai' as const, limit: 30, period: 'day' as const };
    expect(quotaMessage(ai)).toBe('Your household has used its 30 shared AI requests for today. They reset at midnight UTC.');
    expect(localizeMessage(quotaMessage(ai), 'es')).toBe('Tu hogar ya usó sus 30 solicitudes de IA compartidas de hoy. Se renuevan a la medianoche (UTC).');
    const yt = { ...ai, kind: 'youtube_search' as const, limit: 100 };
    expect(localizeMessage(quotaMessage(yt), 'es')).toMatch(/^Tu hogar ya usó sus 100 búsquedas de YouTube compartidas de hoy\./);
  });
});

// ---------- With the AI and YouTube faked ----------

const mockParse = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  class FakeAnthropic {
    static APIError = actual.APIError;
    static APIConnectionTimeoutError = actual.APIConnectionTimeoutError;
    static RateLimitError = actual.RateLimitError;
    static AuthenticationError = actual.AuthenticationError;
    static BadRequestError = actual.BadRequestError;
    beta = { messages: { parse: (...args: unknown[]) => mockParse(...args) } };
  }
  return { __esModule: true, ...actual, default: FakeAnthropic };
});

import { handleApi } from '../server/core';
import { youtubeSearch } from '../server/social';
import { memoryCache } from '../server/limits';

const REQUEST = {
  inventory: [{ name: 'onion', amount: '2', daysLeft: 3 }],
  staples: [],
  likes: [],
  dislikes: [],
  allergies: [],
  favoriteRestaurants: [],
  topRated: [],
  lowRated: [],
  recentCooks: [],
  filters: { canBuy: 1 },
};
const REPLY = {
  recipes: [
    {
      title: 'Cebollas caramelizadas',
      minutes: 30,
      kind: 'recipe',
      cuisine: 'french',
      tags: [],
      ingredients: [{ name: 'onion', use: 'all', optional: false, amount: '2 medium' }],
      steps: ['Rebana la cebolla.'],
      why: 'Usa tus cebollas.',
      servings: 2,
      copycat: null,
    },
  ],
  tryNext: [],
};

describe('AI answers in the app language', () => {
  const ENV = { ...process.env };
  const bankWrites: string[] = [];
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
    process.env.SUPABASE_URL = 'https://bank.test';
    process.env.SUPABASE_SECRET_KEY = 'secret';
    global.fetch = (async (url: string) => {
      bankWrites.push(String(url));
      return new Response('[]', { status: 201 });
    }) as unknown as typeof fetch;
  });
  afterAll(() => {
    process.env = ENV;
  });
  beforeEach(() => {
    mockParse.mockReset();
    bankWrites.length = 0;
  });

  test('Spanish: the prompt asks for Spanish, and the answer stays out of the English recipe bank', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: REPLY });
    const out = await handleApi('recipes', { ...REQUEST, lang: 'es' });
    expect(out.status).toBe(200);
    const system = mockParse.mock.calls[0][0].system as string;
    expect(system).toMatch(/LANGUAGE: The user reads the app in Spanish/);
    expect(system).toMatch(/Keep these in English/);
    expect(bankWrites).toEqual([]);
  });

  test('English: no language rule, and the answer goes to the bank as before', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: REPLY });
    await handleApi('recipes', REQUEST);
    expect(mockParse.mock.calls[0][0].system).not.toMatch(/LANGUAGE:/);
    expect(bankWrites.some((u) => u.includes('recipe_bank'))).toBe(true);
  });

  test('errors come back in Spanish', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'refusal', parsed_output: null });
    const out = await handleApi('food-photo', { imageBase64: 'x'.repeat(200), mediaType: 'image/jpeg', lang: 'es' });
    expect(out).toEqual({ status: 422, body: { error: 'No se pudo leer esta imagen.' } });
  });

  // An answer that came back cut off or in the wrong shape: words a person understands.
  test.each([
    ['recipes', REQUEST, "Could not read the AI's answer. Try again.", 'No se pudo leer la respuesta de la IA. Intenta de nuevo.'],
    [
      'receipt',
      { imageBase64: 'x'.repeat(200), mediaType: 'image/jpeg' },
      'Could not read the receipt. Try again with a clearer, flatter photo or screenshot.',
      'No se pudo leer el ticket. Intenta de nuevo con una foto más nítida y con el ticket bien estirado, o una captura de pantalla.',
    ],
  ] as const)('an unreadable answer to %s says to try again, in both languages', async (route, request, en, es) => {
    for (const [lang, error] of [
      ['en', en],
      ['es', es],
    ] as const) {
      mockParse.mockResolvedValue({ stop_reason: 'max_tokens', parsed_output: null });
      const out = await handleApi(route, { ...request, lang });
      expect(out).toEqual({ status: 502, body: { error } });
      expect(error).not.toMatch(/stop_reason|model output|parse/i);
    }
  });
});

describe('YouTube cache is kept per language', () => {
  const OLD = process.env.YOUTUBE_API_KEY;
  beforeAll(() => {
    process.env.YOUTUBE_API_KEY = 'test-key';
  });
  afterAll(() => {
    process.env.YOUTUBE_API_KEY = OLD;
  });
  test('the same words in Spanish are a separate search', async () => {
    const urls: string[] = [];
    const hit = { items: [{ id: { videoId: 'aaaaaaaaaaa' }, snippet: { title: 'Sopa', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa', channelTitle: 'A' } }] };
    const f = (async (u: string) => {
      urls.push(String(u));
      return new Response(JSON.stringify(hit), { status: 200 });
    }) as unknown as typeof fetch;
    const cache = memoryCache();
    await youtubeSearch({ query: 'sopa de lentejas' }, { fetch: f, cache });
    await youtubeSearch({ query: 'sopa de lentejas', lang: 'es' }, { fetch: f, cache });
    await youtubeSearch({ query: 'sopa de lentejas', lang: 'es' }, { fetch: f, cache });
    // The video descriptions are asked for once, by id; the searches are what's per language.
    const searches = urls.filter((u) => u.includes('/search?'));
    expect(searches).toHaveLength(2);
    expect(searches[1]).toMatch(/relevanceLanguage=es/);
    expect(searches[1]).toMatch(/q=sopa\+de\+lentejas\+receta/);
    expect(searches[0]).not.toMatch(/relevanceLanguage/);
    expect(urls.filter((u) => u.includes('/videos?'))).toHaveLength(1);
  });
});
