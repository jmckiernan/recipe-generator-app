import {
  amountOf,
  captionIngredients,
  cleanVideoTitle,
  dishFromTitle,
  inspiredByVideo,
  normalizeInstagramHandle,
  parseCaption,
  parseSocialUrl,
  parseYoutubeChannelInput,
  recipeFromCaption,
  recipeHint,
  recipeLinks,
  recipeSourceLabel,
  titleFromCaption,
  withVideo,
  youtubeVideoMeta,
} from '../src/domain/social';
import { instagramPost, parseInstagramHtml, youtubeChannels, youtubeSearch, youtubeVideo } from '../server/social';
import { createHash } from 'node:crypto';
import { handleApi } from '../server/core';
import { memoryCache, type Meter, type Quota, type QuotaKind, supabaseHeaders, supabaseServer } from '../server/limits';
import type { Recipe } from '../src/domain/types';

describe('social links', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('YouTube %s', (url, id) => {
    expect(parseSocialUrl(url)).toEqual({ platform: 'youtube', videoId: id });
  });

  it.each([
    ['https://www.instagram.com/p/C1a2B3c4D5e/', 'C1a2B3c4D5e', 'p'],
    ['https://instagram.com/reel/C1a2B3c4D5e/?igsh=xyz', 'C1a2B3c4D5e', 'reel'],
    ['https://www.instagram.com/reels/C1a2B3c4D5e', 'C1a2B3c4D5e', 'reel'],
    ['https://www.instagram.com/somecook/p/C1a2B3c4D5e/', 'C1a2B3c4D5e', 'p'],
  ])('Instagram %s', (url, code, kind) => {
    expect(parseSocialUrl(url)).toEqual({ platform: 'instagram', code, kind });
  });

  it('ignores other links', () => {
    expect(parseSocialUrl('https://www.seriouseats.com/recipe')).toBeNull();
    expect(parseSocialUrl('https://www.youtube.com/@joshuaweissman')).toBeNull();
    expect(parseSocialUrl('https://www.instagram.com/somecook/')).toBeNull();
    expect(parseSocialUrl('not a link')).toBeNull();
  });

  it('reads Instagram handles', () => {
    expect(normalizeInstagramHandle('@Half.Baked_Harvest')).toBe('half.baked_harvest');
    expect(normalizeInstagramHandle('https://www.instagram.com/someone/')).toBe('someone');
    expect(normalizeInstagramHandle('two words')).toBeNull();
    expect(normalizeInstagramHandle('.dot')).toBeNull();
  });

  it('reads YouTube channel input', () => {
    expect(parseYoutubeChannelInput('@JoshuaWeissman')).toEqual({ handle: 'JoshuaWeissman' });
    expect(parseYoutubeChannelInput('https://www.youtube.com/@babish/videos')).toEqual({ handle: 'babish' });
    expect(parseYoutubeChannelInput('https://www.youtube.com/channel/UCJHA_jMfCvEnv-3kRjTCQXw')).toEqual({
      channelId: 'UCJHA_jMfCvEnv-3kRjTCQXw',
    });
    expect(parseYoutubeChannelInput('Kenji Lopez-Alt')).toEqual({ query: 'Kenji Lopez-Alt' });
    expect(parseYoutubeChannelInput('  ')).toBeNull();
  });
});

const YT_DESCRIPTION = `These garlic butter noodles take 15 minutes and use stuff you already have!

🔪 GET MY COOKBOOK: https://amzn.to/abc123

INGREDIENTS (serves 2)
▢ 8 oz spaghetti
▢ 4 tbsp butter
▢ 6 cloves garlic, minced
▢ 1/2 cup parmesan, grated
▢ 1 tsp red pepper flakes (optional)
▢ Salt to taste

INSTRUCTIONS
1. Boil the spaghetti in salted water until al dente. Save 1 cup of pasta water.
2. Melt the butter in a pan and cook the garlic for 1 minute.
3. Toss the noodles with the garlic butter, parmesan and a splash of pasta water.

Prep time: 5 min
Cook time: 10 min

0:00 Intro
1:12 Garlic butter

FOLLOW ME
Instagram: https://instagram.com/cook
#pasta #garlicnoodles`;

const IG_CAPTION = `Crispy chickpea salad 🥗 my lunch all week!!

Ingredients:
- 1 can chickpeas, drained
- 1 cucumber, diced
- 2 tbsp olive oil
- 1 lemon, juiced
- ½ red onion

Toss the chickpeas with oil and roast at 425°F for 20 min. Mix everything with the lemon. Done!

#mealprep #salad #healthyrecipes`;

describe('reading recipes from descriptions and captions', () => {
  it('finds ingredients, steps, servings, and time in a YouTube description', () => {
    const p = parseCaption(YT_DESCRIPTION);
    expect(p.ingredientLines).toEqual([
      '8 oz spaghetti',
      '4 tbsp butter',
      '6 cloves garlic, minced',
      '1/2 cup parmesan, grated',
      '1 tsp red pepper flakes (optional)',
      'Salt to taste',
    ]);
    expect(p.steps).toHaveLength(3);
    expect(p.steps[0]).toMatch(/^Boil the spaghetti/);
    expect(p.servings).toBe(2);
    expect(p.minutes).toBe(15);
    expect(p.links).toEqual([]); // amazon and instagram are never the recipe
  });

  it('finds a recipe in an Instagram caption with a paragraph method', () => {
    const p = parseCaption(IG_CAPTION);
    expect(p.ingredientLines).toHaveLength(5);
    expect(p.steps.join(' ')).toMatch(/roast at 425°F/);
    expect(p.steps.join(' ')).not.toMatch(/#mealprep/);
  });

  it('reads a one-line ingredient list', () => {
    const p = parseCaption('Ingredients: 2 eggs, 1 cup flour, a pinch of salt, 1 cup milk\nWhisk and fry.');
    expect(p.ingredientLines).toEqual(['2 eggs', '1 cup flour', 'a pinch of salt', '1 cup milk']);
  });

  it('picks up measured lines without a heading', () => {
    const p = parseCaption('Easy tacos tonight\n1 lb ground beef\n8 tortillas\n1 cup salsa\n\nSubscribe for more!');
    expect(p.ingredientLines).toEqual(['1 lb ground beef', '8 tortillas', '1 cup salsa']);
  });

  it('finds the link to the written recipe', () => {
    const text = `Shop my knives: https://mystore.com/knives
Get the full written recipe here: https://www.cookblog.com/recipes/garlic-noodles/
Business: https://twitter.com/me`;
    expect(recipeLinks(text)[0]).toBe('https://www.cookblog.com/recipes/garlic-noodles/');
    expect(recipeLinks(text)).not.toContain('https://mystore.com/knives');
  });

  it('keeps amounts as written', () => {
    expect(amountOf('2 cups flour, sifted')).toBe('2 cups');
    expect(amountOf('6 cloves garlic')).toBe('6 cloves');
    expect(amountOf('½ red onion')).toBe('½');
    expect(amountOf('Salt to taste')).toBeUndefined();
    const ings = captionIngredients(['8 oz spaghetti', '6 cloves garlic, minced', 'Salt to taste']);
    expect(ings.map((i) => [i.name, i.amount])).toEqual([
      ['spaghetti', '8 oz'],
      ['garlic', '6 cloves'],
      ['salt', undefined],
    ]);
  });

  it('builds a recipe that links to the video', () => {
    const r = recipeFromCaption(YT_DESCRIPTION, {
      platform: 'youtube',
      id: 'dQw4w9WgXcQ',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Garlic Butter Noodles',
      creator: 'Some Cook',
    })!;
    expect(r.id).toBe('yt-dqw4w9wgxcq');
    expect(r.ingredients.map((i) => i.name)).toEqual(expect.arrayContaining(['spaghetti', 'butter', 'garlic', 'parmesan']));
    expect(r.ingredients.find((i) => i.name === 'red pepper flake')?.optional).toBe(true);
    expect(r.sourceUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(r.video).toMatchObject({ platform: 'youtube', creator: 'Some Cook', recipeFrom: 'caption' });
    expect(r.servings).toBe(2);
    expect(recipeSourceLabel(r)).toBe('Some Cook · YouTube');
  });

  it('returns null when there is no recipe', () => {
    expect(recipeFromCaption('New video every Tuesday! Link in bio 🔗 #food', { platform: 'instagram', id: 'abc12', url: 'x', title: 't' })).toBeNull();
  });

  it('keeps the creator site as the source when the recipe came from there', () => {
    const site: Recipe = {
      id: 'web-cookblog-com-noodles',
      title: 'Noodles',
      minutes: 15,
      kind: 'recipe',
      tags: ['imported'],
      ingredients: [],
      steps: [],
      sourceUrl: 'https://cookblog.com/noodles',
    };
    const r = withVideo(site, { platform: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ', title: 'N' }, 'site');
    expect(r.sourceUrl).toBe('https://cookblog.com/noodles');
    expect(r.video?.url).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(r.tags).toContain('youtube');
  });

  it('cleans up titles', () => {
    expect(cleanVideoTitle('The BEST Garlic Noodles | Easy 15 Minute Recipe #shorts')).toBe('The BEST Garlic Noodles');
    expect(cleanVideoTitle('Pho #shorts')).toBe('Pho');
    expect(titleFromCaption(IG_CAPTION, 'x')).toBe('Crispy chickpea salad 🥗 my lunch all week');
    expect(titleFromCaption('#food\nIngredients:\n2 eggs', 'Recipe from @me')).toBe('Recipe from @me');
  });
});

describe('saying up front whether a video has a written recipe', () => {
  it('knows when the recipe is in the description', () => {
    expect(recipeHint(YT_DESCRIPTION)).toBe('written');
    expect(recipeHint(IG_CAPTION)).toBe('written');
  });

  it('knows when the description links to the recipe', () => {
    expect(recipeHint('So good!\nGet the full written recipe here: https://www.cookblog.com/garlic-noodles/')).toBe('link');
    expect(recipeHint('Printable: https://www.cookblog.com/recipes/garlic-noodles/')).toBe('link');
  });

  it("says maybe when there's something AI or a linked page could read", () => {
    expect(recipeHint('I used about 2 cups of rice and 3 tbsp of soy sauce, then fried it all together.')).toBe('maybe');
    expect(recipeHint('Ingredientes: arroz, pollo y ajo. ¡Buen provecho!')).toBe('maybe');
    expect(recipeHint('Full post: https://www.cookblog.com/garlic-noodles/')).toBe('maybe');
  });

  it('says none for a challenge video, a vlog, or an empty description', () => {
    const challenge = `I cooked with $1 vs $10,000 worth of ingredients and the results were insane.

Get my cookbook: https://www.amazon.com/dp/123456
Instagram: https://instagram.com/nick
TikTok: https://tiktok.com/@nick
Merch: https://shop.example.com/collections/all
My website: https://www.example.com/

#cooking #challenge`;
    expect(recipeHint(challenge)).toBe('none');
    expect(recipeHint('')).toBe('none');
    expect(recipeHint('New video every Tuesday! Link in bio 🔗 #food')).toBe('none');
  });

  it("doesn't guess without the description", () => {
    expect(recipeHint(undefined)).toBeUndefined();
  });
});

describe('a recipe AI wrote for a video with none', () => {
  it('suggests the dish from the title, without the clickbait', () => {
    expect(dishFromTitle('The BEST Garlic Noodles!! | Easy 15 Minute Recipe #shorts')).toBe('Garlic Noodles');
    expect(dishFromTitle('How to Make Chicken Tikka Masala')).toBe('Chicken Tikka Masala');
    // A challenge video: nothing to strip; the person types the dish.
    expect(dishFromTitle('What Can You Cook With $10,000?')).toBe('What Can You Cook With $10,000');
  });

  it("is the person's own recipe, links to the video, and never passes for the creator's", () => {
    const meta = youtubeVideoMeta({ id: 'dQw4w9WgXcQ', title: 'Lobster Mac | $10,000 Challenge', channelTitle: 'Some Cook', thumbnail: 'https://i.ytimg.com/x.jpg' });
    const written: Recipe = { id: '', title: 'Lobster mac and cheese', minutes: 45, kind: 'recipe', tags: ['idea'], ingredients: [], steps: [], source: 'user' };
    const r = inspiredByVideo(written, meta);
    expect(r.id).toBe('yt-dqw4w9wgxcq-ai');
    expect(r.source).toBe('user');
    expect(r.sourceUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(r.tags).toEqual(expect.arrayContaining(['idea', 'youtube']));
    expect(r.video).toEqual({
      platform: 'youtube',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      creator: 'Some Cook',
      thumbnail: 'https://i.ytimg.com/x.jpg',
      recipeFrom: 'inspired',
    });
  });
});

// ---------- Server: YouTube and Instagram, with the network faked ----------

type Call = { url: string };
function fakeFetch(routes: Record<string, unknown>, calls: Call[] = [], status = 200): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push({ url });
    const key = Object.keys(routes).find((k) => url.includes(k));
    const body = key ? routes[key] : { error: { errors: [{ reason: 'notFound' }] } };
    const ok = key ? status : 404;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: ok });
  }) as typeof fetch;
}

describe('server: YouTube', () => {
  const OLD = process.env.YOUTUBE_API_KEY;
  beforeAll(() => {
    process.env.YOUTUBE_API_KEY = 'test-key';
  });
  afterAll(() => {
    process.env.YOUTUBE_API_KEY = OLD;
  });

  const snippet = (title: string, channel = 'Cook', published = '2026-12-01T00:00:00Z') => ({
    title,
    channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
    channelTitle: channel,
    publishedAt: published,
    thumbnails: { medium: { url: 'https://i.ytimg.com/vi/x/mqdefault.jpg' } },
  });

  it('searches all of YouTube for recipes', async () => {
    const calls: Call[] = [];
    const f = fakeFetch({ '/search?': { items: [{ id: { videoId: 'aaaaaaaaaaa' }, snippet: snippet('Mac &amp; Cheese') }] } }, calls);
    const r = await youtubeSearch({ query: 'mac and cheese one-pot' }, { fetch: f, cache: memoryCache() });
    expect(r.videos).toEqual([expect.objectContaining({ id: 'aaaaaaaaaaa', title: 'Mac & Cheese', channelTitle: 'Cook' })]);
    expect(calls[0].url).toContain('q=mac+and+cheese+one-pot+recipe');
    expect(calls[0].url).toContain('type=video');
    expect(calls[0].url).toContain('key=test-key');
  });

  it("lists creators' latest uploads without spending search quota", async () => {
    const calls: Call[] = [];
    const f = fakeFetch(
      {
        'playlistId=UUaaaaaaaaaaaaaaaaaaaaaa': {
          items: [{ snippet: { ...snippet('Old', 'A', '2026-11-01T00:00:00Z'), resourceId: { videoId: 'bbbbbbbbbbb' } } }],
        },
        'playlistId=UUbbbbbbbbbbbbbbbbbbbbbb': {
          items: [{ snippet: { ...snippet('New', 'B', '2026-12-05T00:00:00Z'), resourceId: { videoId: 'ccccccccccc' } } }],
        },
      },
      calls,
    );
    const r = await youtubeSearch({ channelIds: ['UCaaaaaaaaaaaaaaaaaaaaaa', 'UCbbbbbbbbbbbbbbbbbbbbbb'] }, { fetch: f, cache: memoryCache() });
    expect(r.videos.map((v) => v.title)).toEqual(['New', 'Old']);
    expect(calls.some((c) => c.url.includes('/search?'))).toBe(false);
  });

  it('sends each result with its full description, in one call that is not a search', async () => {
    const calls: Call[] = [];
    const { meter, log } = fakeMeter(5);
    const f = fakeFetch(
      {
        '/search?': {
          items: [
            { id: { videoId: 'aaaaaaaaaaa' }, snippet: { ...snippet('Noodles'), description: 'Cut short by YouTube…' } },
            { id: { videoId: 'bbbbbbbbbbb' }, snippet: snippet('$1 vs $10,000') },
          ],
        },
        '/videos?': {
          items: [
            { id: 'aaaaaaaaaaa', snippet: { ...snippet('Noodles'), description: 'INGREDIENTS\n8 oz noodles\n4 tbsp butter' } },
            { id: 'bbbbbbbbbbb', snippet: { ...snippet('$1 vs $10,000'), description: 'Subscribe!' } },
          ],
        },
      },
      calls,
    );
    const r = await youtubeSearch({ query: 'noodles' }, { fetch: f, cache: memoryCache(), meter });
    expect(r.videos.map((v) => v.description)).toEqual(['INGREDIENTS\n8 oz noodles\n4 tbsp butter', 'Subscribe!']);
    expect(r.videos.map((v) => recipeHint(v.description))).toEqual(['written', 'none']);
    const videoCalls = calls.filter((c) => c.url.includes('/videos?'));
    expect(videoCalls).toHaveLength(1);
    expect(decodeURIComponent(videoCalls[0].url)).toContain('id=aaaaaaaaaaa,bbbbbbbbbbb');
    expect(log).toEqual(['take youtube_search 1']);
  });

  it('still answers the search when the descriptions cannot be had', async () => {
    const f = fakeFetch({ '/search?': { items: [{ id: { videoId: 'aaaaaaaaaaa' }, snippet: snippet('Noodles') }] } });
    const r = await youtubeSearch({ query: 'noodles' }, { fetch: f, cache: memoryCache() });
    expect(r.videos).toEqual([expect.objectContaining({ id: 'aaaaaaaaaaa', title: 'Noodles' })]);
    expect(r.videos[0].description).toBeUndefined();
  });

  it('finds a channel by handle', async () => {
    const calls: Call[] = [];
    const f = fakeFetch(
      { '/channels?': { items: [{ id: 'UCcccccccccccccccccccccc', snippet: { title: 'Joshua', customUrl: '@joshua', thumbnails: {} } }] } },
      calls,
    );
    const r = await youtubeChannels({ handle: 'joshua' }, { fetch: f, cache: memoryCache() });
    expect(r.channels).toEqual([{ id: 'UCcccccccccccccccccccccc', title: 'Joshua', handle: 'joshua', thumbnail: undefined }]);
    expect(decodeURIComponent(calls[0].url)).toContain('forHandle=@joshua');
  });

  it('gets the full description of a video', async () => {
    const f = fakeFetch({
      '/videos?': {
        items: [{ id: 'ddddddddddd', snippet: { ...snippet('Tacos'), description: 'INGREDIENTS\n1 lb beef' }, contentDetails: { duration: 'PT12M40S' } }],
      },
    });
    const v = await youtubeVideo({ videoId: 'ddddddddddd' }, { fetch: f, cache: memoryCache() });
    expect(v.description).toBe('INGREDIENTS\n1 lb beef');
    expect(v.minutes).toBe(13);
  });

  it('explains a used-up quota', async () => {
    const f = fakeFetch({ '/search?': { error: { errors: [{ reason: 'quotaExceeded' }] } } }, [], 403);
    await expect(youtubeSearch({ query: 'soup quota' }, { fetch: f, cache: memoryCache() })).rejects.toMatchObject({ status: 429 });
  });

  it('says when the key is missing', async () => {
    delete process.env.YOUTUBE_API_KEY;
    await expect(youtubeVideo({ videoId: 'eeeeeeeeeee' }, { fetch: fakeFetch({}), cache: memoryCache() })).rejects.toMatchObject({ status: 503 });
    process.env.YOUTUBE_API_KEY = 'test-key';
  });
});

// ---------- Daily limits and the shared cache ----------

function fakeMeter(limit: number) {
  const used: Partial<Record<QuotaKind, number>> = {};
  const log: string[] = [];
  const q = (kind: QuotaKind, allowed: boolean): Quota => ({ allowed, plan: 'free', kind, used: used[kind] ?? 0, limit });
  const meter: Meter = {
    async take(kind, n = 1) {
      const u = used[kind] ?? 0;
      if (u + n > limit) {
        log.push(`refused ${kind} ${n}`);
        return q(kind, false);
      }
      used[kind] = u + n;
      log.push(`take ${kind} ${n}`);
      return q(kind, true);
    },
    async refund(kind, n = 1) {
      used[kind] = Math.max(0, (used[kind] ?? 0) - n);
      log.push(`refund ${kind} ${n}`);
    },
    async peek(kind) {
      return q(kind, true);
    },
  };
  return { meter, log, used };
}

describe('server: daily limits and cache', () => {
  const OLD = process.env.YOUTUBE_API_KEY;
  beforeAll(() => {
    process.env.YOUTUBE_API_KEY = 'test-key';
  });
  afterAll(() => {
    process.env.YOUTUBE_API_KEY = OLD;
  });
  const hit = { items: [{ id: { videoId: 'aaaaaaaaaaa' }, snippet: { title: 'Soup', channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa', channelTitle: 'A' } }] };
  const creators = ['UCaaaaaaaaaaaaaaaaaaaaaa', 'UCbbbbbbbbbbbbbbbbbbbbbb', 'UCcccccccccccccccccccccc'];

  it('counts a search once; the same search again comes from the shared cache for free', async () => {
    const calls: Call[] = [];
    const cache = memoryCache();
    const { meter, log } = fakeMeter(5);
    const ctx = { fetch: fakeFetch({ '/search?': hit, '/videos?': { items: [] } }, calls), cache, meter };
    const a = await youtubeSearch({ query: 'lentil soup' }, ctx);
    expect(a.quota).toMatchObject({ used: 1, limit: 5 });
    // Someone else, same search: no YouTube call, nothing taken.
    const other = fakeMeter(5);
    const b = await youtubeSearch({ query: 'lentil soup' }, { ...ctx, meter: other.meter });
    expect(b.videos).toEqual(a.videos);
    // The search and its descriptions, once.
    expect(calls.map((c) => new URL(c.url).pathname.split('/').pop())).toEqual(['search', 'videos']);
    expect(log).toEqual(['take youtube_search 1']);
    expect(other.log).toEqual([]);
    expect(b.quota).toMatchObject({ used: 0 });
  });

  it('takes one search per creator, all or nothing', async () => {
    const calls: Call[] = [];
    const { meter, used } = fakeMeter(5);
    used.youtube_search = 3;
    const ctx = { fetch: fakeFetch({ '/search?': hit }, calls), cache: memoryCache(), meter };
    await expect(youtubeSearch({ query: 'stew', channelIds: creators }, ctx)).rejects.toMatchObject({
      status: 429,
      message: expect.stringContaining('needs 3 YouTube searches (one per creator) and you have 2 left'),
    });
    expect(calls).toHaveLength(0);
    expect(used.youtube_search).toBe(3);
    const r = await youtubeSearch({ query: 'stew', channelIds: creators.slice(0, 2) }, ctx);
    expect(r.quota).toMatchObject({ used: 5 });
    await expect(youtubeSearch({ query: 'chili' }, ctx)).rejects.toMatchObject({
      status: 429,
      message: expect.stringContaining("You've used your 5 free YouTube searches for today"),
    });
  });

  it("doesn't count creators' latest videos", async () => {
    const { meter, log } = fakeMeter(5);
    const f = fakeFetch({ playlistItems: { items: [] } });
    const r = await youtubeSearch({ channelIds: creators }, { fetch: f, cache: memoryCache(), meter });
    expect(log).toEqual([]);
    expect(r.quota).toMatchObject({ used: 0, limit: 5 });
  });

  it('gives the search back when YouTube fails', async () => {
    const { meter, log, used } = fakeMeter(5);
    const f = fakeFetch({ '/search?': { error: { errors: [{ reason: 'quotaExceeded' }] } } }, [], 403);
    await expect(youtubeSearch({ query: 'pho' }, { fetch: f, cache: memoryCache(), meter })).rejects.toMatchObject({ status: 429 });
    expect(log).toEqual(['take youtube_search 1', 'refund youtube_search 1']);
    expect(used.youtube_search).toBe(0);
  });

  it('counts AI requests, refuses over the limit, and refunds failures', async () => {
    const OLD_AI = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY; // so the AI call fails without reaching Claude
    try {
      const { meter, log, used } = fakeMeter(2);
      const body = { text: 'Ingredients: 2 eggs, 1 cup flour. Whisk and fry.', platform: 'youtube' };
      const failed = await handleApi('read-recipe-text', body, { meter });
      expect(failed.status).toBe(503);
      expect(log).toEqual(['take ai 1', 'refund ai 1']);
      used.ai = 2;
      const over = await handleApi('read-recipe-text', body, { meter });
      expect(over.status).toBe(429);
      expect((over.body as { error: string }).error).toContain('2 free AI requests');
      // Reading a web page isn't AI: not counted.
      log.length = 0;
      await handleApi('fetch-recipe', { url: 'not a link' }, { meter });
      expect(log).toEqual([]);
    } finally {
      process.env.ANTHROPIC_API_KEY = OLD_AI;
    }
  });
});

describe('server: Supabase limits and cache', () => {
  it('sends new secret keys only as apikey, legacy keys as a Bearer token too', () => {
    expect(supabaseHeaders('sb_secret_abc')).toEqual({ apikey: 'sb_secret_abc', 'content-type': 'application/json' });
    expect(supabaseHeaders('eyJhbGc.x.y')).toMatchObject({ apikey: 'eyJhbGc.x.y', authorization: 'Bearer eyJhbGc.x.y' });
  });

  type Req = { url: string; method: string; body?: string; headers: Record<string, string> };
  function fakeSupabase(answer: (r: Req) => Response) {
    const reqs: Req[] = [];
    const f = (async (input: string | URL | Request, init?: RequestInit) => {
      const r = { url: String(input), method: init?.method ?? 'GET', body: init?.body as string, headers: init?.headers as Record<string, string> };
      reqs.push(r);
      return answer(r);
    }) as typeof fetch;
    return { f, reqs };
  }

  it('takes quota through the use_quota function', async () => {
    const { f, reqs } = fakeSupabase(() => Response.json({ allowed: true, plan: 'free', kind: 'youtube_search', used: 2, limit: 5 }));
    const q = await supabaseServer('https://x.supabase.co/', 'sb_secret_abc', f).meterFor('user-1').take('youtube_search', 2);
    expect(q).toMatchObject({ allowed: true, used: 2 });
    expect(reqs[0].url).toBe('https://x.supabase.co/rest/v1/rpc/use_quota');
    expect(JSON.parse(reqs[0].body!)).toEqual({ p_user: 'user-1', p_kind: 'youtube_search', p_amount: 2 });
    expect(reqs[0].headers.authorization).toBeUndefined();
  });

  it('lets requests through if the limits table is missing (migration not run)', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { f } = fakeSupabase(() => new Response('{"message":"not found"}', { status: 404 }));
    const q = await supabaseServer('https://x.supabase.co', 'sb_secret_abc', f).meterFor('user-1').take('ai');
    expect(q.allowed).toBe(true);
    err.mockRestore();
  });

  it('shares cached answers through api_cache, keyed by a hash', async () => {
    const stored: Record<string, unknown> = {};
    const { f, reqs } = fakeSupabase((r) => {
      if (r.method === 'POST') {
        const row = JSON.parse(r.body!);
        stored[row.key] = row.value;
        return new Response(null, { status: 201 });
      }
      const key = r.url.match(/key=eq\.([0-9a-f]+)/)?.[1] ?? '';
      return Response.json(key in stored ? [{ value: stored[key], expires_at: new Date(Date.now() + 60_000).toISOString() }] : []);
    });
    const a = supabaseServer('https://x.supabase.co', 'sb_secret_abc', f).cache;
    const k = `yt:search?q=test-${Math.random()}`;
    expect(await a.get(k)).toBeUndefined();
    await a.put(k, { items: [1] }, 60_000);
    const post = reqs.find((r) => r.method === 'POST')!;
    expect(post.url).toContain('/rest/v1/api_cache?on_conflict=key');
    expect(post.headers.prefer).toContain('merge-duplicates');
    expect(JSON.parse(post.body!).key).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.values(stored)).toEqual([{ items: [1] }]);
    // An answer another function instance saved is read back from Supabase.
    const k2 = `yt:videos?id=${Math.random()}`;
    stored[createHash('sha256').update(k2).digest('hex')] = { from: 'supabase' };
    expect(await a.get(k2)).toEqual({ from: 'supabase' });
  });
});

describe('server: Instagram', () => {
  it('reads the caption from link preview tags', () => {
    const html = `<html><head>
      <meta property="og:title" content="Some Cook on Instagram: &quot;Crispy chickpea salad&quot;" />
      <meta property="og:description" content="1,234 likes, 56 comments - somecook on March 3, 2026: &quot;Crispy chickpea salad&#x1f957;&#10;&#10;Ingredients:&#10;1 can chickpeas&#10;2 tbsp olive oil&quot;." />
      <meta property="og:image" content="https://scontent.cdninstagram.com/x.jpg" />
    </head></html>`;
    const p = parseInstagramHtml(html, 'https://www.instagram.com/p/abcde/');
    expect(p.author).toBe('somecook');
    expect(p.caption).toBe('Crispy chickpea salad🥗\n\nIngredients:\n1 can chickpeas\n2 tbsp olive oil');
    expect(p.thumbnail).toBe('https://scontent.cdninstagram.com/x.jpg');
  });

  it('returns an empty caption when Instagram asks to log in', async () => {
    const f = fakeFetch({ 'instagram.com/reel/abcde': '<html><head><title>Login • Instagram</title></head></html>' });
    const p = await instagramPost({ code: 'abcde', kind: 'reel' }, f);
    expect(p).toEqual({ url: 'https://www.instagram.com/reel/abcde/', caption: '', author: undefined, thumbnail: undefined });
  });
});
