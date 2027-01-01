// A stand-in for the Claude Messages API. The real server code (server/core.ts,
// server/social.ts) talks to it through the Anthropic SDK; it answers each call
// shape (recipes, recipe idea, high-protein rewrite, receipt, food photo, parse-items,
// read-recipe-text, find-recipes) with a valid, deterministic answer built from the
// prompt. A test can queue other answers for its namespace: an exact JSON reply
// (e.g. a recipe that holds an allergen; a MEAL_ASKED tag in it becomes the meal the app
// asked for), a refusal, malformed text, an API error, a dropped connection or a timeout.

import { isAllergen } from '../../src/domain/taste';
import { MEAL_ASKED } from '../support/control';

export type AiRoute = 'recipes' | 'idea' | 'high-protein' | 'receipt' | 'order' | 'food-photo' | 'parse-items' | 'read-recipe-text' | 'find-recipes';

export type Scripted =
  | { json: unknown; delayMs?: number }
  | { text: string; delayMs?: number }
  | { refusal: true }
  | { status: number; type?: string; message?: string }
  | { timeout: true }
  | { networkError: true };

export interface AiCall {
  route: AiRoute;
  system: string;
  prompt: string;
  model: string;
  at: number;
  /** Images sent with the prompt (a receipt photo, an order's screenshots). */
  images: number;
}

const queues = new Map<string, Scripted[]>();
const calls = new Map<string, AiCall[]>();

export function scriptAi(ns: string, route: AiRoute, replies: Scripted[]) {
  const k = `${ns}|${route}`;
  queues.set(k, [...(queues.get(k) ?? []), ...replies]);
}
export const aiCalls = (ns: string): AiCall[] => calls.get(ns) ?? [];
export function resetAi(ns: string) {
  for (const k of [...queues.keys()]) if (k.startsWith(`${ns}|`)) queues.delete(k);
  calls.delete(ns);
}

interface Block {
  type: string;
  text?: string;
}
interface MessagesBody {
  model: string;
  system?: string | Block[];
  messages: { role: string; content: string | Block[] }[];
  tools?: { name: string; type?: string; allowed_domains?: string[] }[];
}

const textOf = (c: string | Block[] | undefined): string =>
  typeof c === 'string' ? c : (c ?? []).map((b) => (b.type === 'text' ? (b.text ?? '') : '')).join('\n');

function routeOf(body: MessagesBody, prompt: string): AiRoute | undefined {
  const sys = textOf(body.system);
  if (body.tools?.some((t) => t.name === 'report_recipes')) return 'find-recipes';
  if (sys.startsWith('You are the recipe engine inside Already Dinner')) return prompt.startsWith('Write ONE complete home recipe') ? 'idea' : 'recipes';
  if (sys.startsWith('You rewrite home recipes into high-protein')) return 'high-protein';
  if (sys.startsWith('You read receipts')) return 'receipt';
  if (sys.startsWith('You read online food orders')) return 'order';
  if (sys.startsWith('You list the food in a photo')) return 'food-photo';
  if (sys.startsWith("You read lines from someone's kitchen inventory notes")) return 'parse-items';
  if (sys.startsWith('You read recipe text that a cook wrote')) return 'read-recipe-text';
  return undefined;
}

const list = (line: string | undefined): string[] =>
  !line || /^(none|unknown|none yet)$/i.test(line.trim())
    ? []
    : line
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

const field = (prompt: string, label: string): string | undefined => {
  const m = new RegExp(`^${label.replace(/[()]/g, '\\$&')}:? (.*)$`, 'm').exec(prompt);
  return m?.[1];
};

const safeFor = (allergies: string[]) => (name: string) => !allergies.length || !isAllergen(name, allergies);

/** The meal the app asked for (Tonight's Meal chip), if it named one. */
const mealAsked = (prompt: string) => /^Meal: (breakfast|lunch|dinner|dessert)\./m.exec(prompt)?.[1];

/** A scripted JSON answer, with MEAL_ASKED tags turned into the meal the app asked for. */
const withMealAsked = (json: unknown, prompt: string): unknown =>
  JSON.parse(JSON.stringify(json).replaceAll(JSON.stringify(MEAL_ASKED), JSON.stringify(mealAsked(prompt) ?? 'dinner')));

function recipe(title: string, ingredients: string[], opts: { servings?: number; protein?: number; minutes?: number; why?: string; es?: boolean; meal?: string }) {
  return {
    title,
    minutes: opts.minutes ?? 20,
    kind: 'recipe' as const,
    cuisine: 'american',
    // The meal the app asked for (Tonight's Meal chip), so its filter keeps the ideas.
    tags: [opts.meal ?? 'dinner', 'e2e'],
    ingredients: ingredients.map((name, i) => ({ name, use: i === 0 ? ('all' as const) : ('some' as const), optional: false, amount: i === 0 ? '1 lb' : '1 cup' })),
    steps: opts.es ? ['Prepara los ingredientes.', 'Cocina todo junto 15 minutos.'] : ['Prep everything.', 'Cook it all together for 15 minutes.'],
    why: opts.why ?? (opts.es ? 'Usa lo que tienes.' : 'Uses what you have.'),
    servings: opts.servings ?? 2,
    nutrition: { kcal: 520, protein: opts.protein ?? 24, carbs: 40, fat: 18 },
    copycat: null,
  };
}

function recipesReply(prompt: string, system: string) {
  const es = /Spanish/.test(system);
  const count = Number(/^Suggest (\d+) recipes/m.exec(prompt)?.[1] ?? 4);
  const allergies = list(field(prompt, 'Allergies (hard rule)'));
  const safe = safeFor(allergies);
  const inv = [...prompt.matchAll(/^- (.+?) \((.*?), (EXPIRED|\d+ days left)/gm)].filter((m) => m[3] !== 'EXPIRED').map((m) => m[1]);
  const must = /^MUST USE: .*?: (.*)\. Other inventory/m.exec(prompt)?.[1]?.split(', ') ?? [];
  const servings = Number(/^Servings: cook for (\d+)/m.exec(prompt)?.[1] ?? 2);
  const protein = /^Protein: every recipe must give at least (\d+) g/m.exec(prompt) ? 38 : 22;
  const maxMinutes = Number(/maxMinutes=(\d+)/.exec(prompt)?.[1] ?? 30);
  const meal = mealAsked(prompt);
  const pool = [...new Set([...must, ...inv])].filter(safe);
  const extras = ['rice', 'onion', 'garlic', 'carrot', 'black beans', 'potato'].filter(safe);
  const recipes = Array.from({ length: Math.max(1, Math.min(count, 6)) }, (_, k) => {
    const main = pool[k % Math.max(pool.length, 1)] ?? extras[k % extras.length];
    const ings = [...new Set([main, ...must.filter(safe), extras[k % extras.length], extras[(k + 1) % extras.length]])].filter(Boolean);
    const title = es ? `Sartén E2E de ${main} #${k + 1}` : `E2E ${main} skillet #${k + 1}`;
    return recipe(title, ings, { servings, protein, minutes: Math.min(maxMinutes, 25), es, meal });
  });
  return { recipes, tryNext: [{ ingredient: 'lemon', why: es ? 'Le da frescura.' : 'Brightens rich dishes.' }] };
}

function ideaReply(prompt: string, system: string) {
  const es = /Spanish/.test(system);
  const dish = /^Write ONE complete home recipe for this dish the user wants to make: "(.*)"\.$/m.exec(prompt)?.[1] ?? 'Mystery dish';
  const allergies = list(field(prompt, 'Allergies (hard rule)')?.replace(/\. If the dish normally.*$/, ''));
  const known = list(/^Ingredients they know it has \(include all of them\): (.*)$/m.exec(prompt)?.[1]);
  const servings = Number(/^Servings: (\d+)/m.exec(prompt)?.[1] ?? 2);
  const ings = [...known, 'onion', 'garlic'].filter(safeFor(allergies));
  return { recipes: [recipe(dish, ings.length ? ings : ['rice'], { servings, es })], tryNext: [] };
}

function highProteinReply(prompt: string, system: string) {
  const es = /Spanish/.test(system);
  const grams = Number(/at least (\d+) g of protein/.exec(prompt)?.[1] ?? 30);
  const title = field(prompt, 'Title') ?? 'Recipe';
  const servings = Number(field(prompt, 'Servings') ?? 2);
  const allergies = list(field(prompt, 'Allergies (hard rule)'));
  const safe = safeFor(allergies);
  const ings = [...prompt.matchAll(/^- (.*?)( \(optional\))?$/gm)].map((m) => m[1]).filter((l) => !/^\d+\./.test(l));
  const names = ings.map((l) => l.replace(/^[\d½¼¾⅓⅔.\/ ]+(cups?|tbsp|tsp|lb|oz|g|cloves?|cans?|small|medium|large|head|a handful)?\s*/i, '').trim()).filter(Boolean);
  const extra = ['chicken breast', 'lentils', 'egg white', 'tofu', 'white beans'].find(safe) ?? 'white beans';
  const out = recipe(es ? `${title} alto en proteína` : `High-protein ${title.toLowerCase()}`, [...names.filter(safe), extra], {
    servings,
    protein: grams + 4,
    es,
  });
  return { recipe: out, changes: [es ? `Añadí ${extra}.` : `Added ${extra}.`, es ? 'Porciones más grandes de proteína.' : 'Bigger protein portion.'] };
}

function parseItemsReply(prompt: string) {
  const groups = (/Group ids:\n([\s\S]*?)\n\nLines:/.exec(prompt)?.[1] ?? '').split('\n').map((g) => g.split(':')[0].trim()).filter(Boolean);
  const lines = [...prompt.matchAll(/^(\d+): (.*)$/gm)];
  return {
    items: lines.map(([, idx, text]) => ({
      line: Number(idx),
      name: text.toLowerCase().replace(/[^a-z\sáéíóúñ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(-2).join(' ') || 'food',
      count: 1,
      size: '',
      brand: '',
      opened: 'unknown',
      date: '',
      dateKind: 'none',
      group: groups[0] ?? 'other',
      notes: '',
      useSoon: /use soon|going off/i.test(text),
    })),
  };
}

function readRecipeReply(prompt: string) {
  const text = /<text>\n([\s\S]*)\n<\/text>/.exec(prompt)?.[1] ?? '';
  const title = field(prompt, 'Video title') ?? 'Video recipe';
  const ingredients = [...text.matchAll(/^[-•*] ?(.+)$/gm)].map((m) => {
    const [, amount = '', name = m[1]] = /^([\d½¼¾⅓⅔./ ]+(?:cups?|tbsp|tsp|lb|oz|g)?)\s+(.*)$/i.exec(m[1].trim()) ?? [];
    return { name: name.toLowerCase(), amount: amount.trim(), optional: false };
  });
  const steps = [...text.matchAll(/^\d+[.)] (.+)$/gm)].map((m) => m[1]);
  const found = ingredients.length > 0;
  return { found, title: found ? title.replace(/#\w+/g, '').trim() : '', minutes: found ? 20 : 0, servings: found ? 2 : 0, ingredients, steps };
}

function findRecipesUse(body: MessagesBody, prompt: string) {
  const sites = body.tools?.find((t) => t.type?.startsWith('web_search'))?.allowed_domains ?? [];
  const have = /They have: (.*?)\. Prefer/.exec(prompt)?.[1] ?? '';
  return {
    recipes: sites.slice(0, 3).flatMap((s) => [
      { title: `E2E ${s} recipe with ${have.split(', ')[0] || 'pantry staples'}`, url: `https://${s}/e2e-recipe-1`, why: 'Uses what you have.' },
      // Not on their sites: the server must drop it.
      { title: 'Off-site recipe', url: 'https://not-a-chosen-site.example/recipe', why: 'Should be dropped.' },
    ]),
  };
}

let seq = 0;
/** What a grocery answer says about the kind of receipt: groceries, for sure, no meal totals. */
export const GROCERY_KIND = { kind: 'grocery', sure: true, subtotal: 0, tax: 0, tip: 0, total: 0, category: 'other', how: 'unknown', people: 0 };

/** A restaurant receipt: the Chipotle one whose name is only in its feedback web address. */
export const MEAL_REPLY = {
  store: 'Chipotle',
  date: '',
  currency: 'USD',
  items: [
    { name: 'smoked brisket bowl', count: 2, price: 29.7, weightLb: 0, brand: '', size: '' },
    { name: 'guacamole', count: 1, price: 2.95, weightLb: 0, brand: '', size: '' },
  ],
  kind: 'restaurant',
  sure: true,
  subtotal: 32.65,
  tax: 2.3,
  tip: 0,
  total: 34.95,
  category: 'fast_food',
  how: 'takeout',
  people: 0,
};

/** The receipt every test reads unless it scripts another: prices, one sold by weight, a brand and size. */
export const RECEIPT_REPLY = {
  store: 'E2E Mart',
  date: '',
  currency: 'USD',
  items: [
    { name: 'milk', count: 1, price: 3.49, weightLb: 0, brand: '', size: '1 gal' },
    { name: 'egg', count: 12, price: 3.99, weightLb: 0, brand: 'Kirkland Signature', size: '12 ct' },
    { name: 'banana', count: 6, price: 1.62, weightLb: 2.7, brand: '', size: '' },
  ],
  ...GROCERY_KIND,
};

/** The online order every test reads unless it scripts another: Safeway through Instacart. */
export const ORDER_REPLY = {
  store: 'Safeway',
  service: 'Instacart',
  date: '',
  currency: 'USD',
  items: [
    { name: 'banana', count: 6, price: 1.74, weightLb: 0, brand: '', size: '' },
    { name: 'greek yogurt', count: 1, price: 5.99, weightLb: 0, brand: 'Fage', size: '32 oz' },
    { name: 'chicken thigh', count: 1, price: 8.47, weightLb: 2.1, brand: '', size: '' },
  ],
  ...GROCERY_KIND,
};

const msg = (model: string, content: unknown[], stop_reason = 'end_turn') => ({
  id: `msg_e2e_${++seq}`,
  type: 'message',
  role: 'assistant',
  model,
  content,
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 812, output_tokens: 640, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'request-id': `req_e2e_${seq}` } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Answers one call to POST /v1/messages for this test namespace. */
export async function fakeMessages(ns: string, request: Request): Promise<Response> {
  const body = (await request.json()) as MessagesBody;
  const prompt = textOf(body.messages[0]?.content);
  const route = routeOf(body, prompt);
  if (!route) return json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'fake anthropic: unknown call' } });
  const content = body.messages[0]?.content;
  const images = typeof content === 'string' ? 0 : (content ?? []).filter((b) => b.type === 'image').length;
  calls.set(ns, [...aiCalls(ns), { route, system: textOf(body.system), prompt, model: body.model, at: Date.now(), images }]);

  const q = queues.get(`${ns}|${route}`);
  const scripted = q?.shift();
  if (scripted) {
    if ('delayMs' in scripted && scripted.delayMs) await sleep(scripted.delayMs);
    if ('timeout' in scripted) throw new TypeError('fetch failed: Operation timed out');
    if ('networkError' in scripted) throw new TypeError('fetch failed: ECONNRESET');
    if ('status' in scripted) {
      return json(scripted.status, {
        type: 'error',
        error: { type: scripted.type ?? (scripted.status === 429 ? 'rate_limit_error' : scripted.status === 529 ? 'overloaded_error' : 'api_error'), message: scripted.message ?? 'fake error' },
      });
    }
    if ('refusal' in scripted) return json(200, msg(body.model, [], 'refusal'));
    if (route === 'find-recipes') {
      const input = 'json' in scripted ? scripted.json : { recipes: [] };
      return json(200, msg(body.model, [{ type: 'tool_use', id: 'toolu_e2e', name: 'report_recipes', input }], 'tool_use'));
    }
    const text = 'json' in scripted ? JSON.stringify(withMealAsked(scripted.json, prompt)) : scripted.text;
    return json(200, msg(body.model, [{ type: 'text', text }]));
  }

  const system = textOf(body.system);
  switch (route) {
    case 'recipes':
      return json(200, msg(body.model, [{ type: 'text', text: JSON.stringify(recipesReply(prompt, system)) }]));
    case 'idea':
      return json(200, msg(body.model, [{ type: 'text', text: JSON.stringify(ideaReply(prompt, system)) }]));
    case 'high-protein':
      return json(200, msg(body.model, [{ type: 'text', text: JSON.stringify(highProteinReply(prompt, system)) }]));
    case 'receipt':
      return json(
        200,
        msg(body.model, [{ type: 'text', text: JSON.stringify(RECEIPT_REPLY) }]),
      );
    case 'order':
      return json(200, msg(body.model, [{ type: 'text', text: JSON.stringify(ORDER_REPLY) }]));
    case 'food-photo':
      return json(
        200,
        msg(body.model, [
          {
            type: 'text',
            text: JSON.stringify({
              items: [
                { name: 'milk', count: 1, amount: 'half full', location: 'fridge' },
                { name: 'spinach', count: 1, amount: '', location: 'fridge' },
                { name: 'frozen peas', count: 2, amount: '', location: 'freezer' },
              ],
            }),
          },
        ]),
      );
    case 'parse-items':
      return json(200, msg(body.model, [{ type: 'text', text: JSON.stringify(parseItemsReply(prompt)) }]));
    case 'read-recipe-text':
      return json(200, msg(body.model, [{ type: 'text', text: JSON.stringify(readRecipeReply(prompt)) }]));
    case 'find-recipes':
      return json(
        200,
        msg(body.model, [{ type: 'tool_use', id: 'toolu_e2e', name: 'report_recipes', input: findRecipesUse(body, prompt) }], 'tool_use'),
      );
  }
}
