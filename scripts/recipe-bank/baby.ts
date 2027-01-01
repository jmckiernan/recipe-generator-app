// One-time AI review of the published bank for the Baby-friendly label (src/domain/baby.ts).
//
// The app's rules decide what's baby-friendly. This review reads each published
// recipe the rules pass, the way a pediatric dietitian would, and can only take the
// label away: in the app a "no" wins and a "yes" still has to pass the rules (AI
// proposes, rules check). It also writes up to three tips for the baby's portion,
// in English and Spanish, that the rules don't give. They go in the recipe as
// `baby: { ok, tips, tipsEs }`, which phones keep (src/sync/bank.ts).
//
//   npm run bank -- baby                               what it would review and cost (reads only)
//   npm run bank -- baby --sample 10 --yes             review a few now, to read them and measure the cost
//   npm run bank -- baby --submit --budget 15 --yes    the rest as one batch, at half price
//   npm run bank -- baby --collect [--wait]            fetch finished batches, rebuild baby-review.md
//   npm run bank -- baby --load [--yes]                write the reviews into the published recipes
//
// Files, in --dir (default recipe-bank/):
//   baby-batches.json  batches sent. Commit it: a wiped machine can download the results again.
//   baby.jsonl         every review received, newest last (the latest per recipe wins)
//   baby-review.md     the reviews written out for a person to read before --load
//
// Run it again after publishing new recipes: it only reviews what has no review yet.
// A recipe edited after its review (load --update-published replaces the whole
// recipe) loses the review, and the next run reviews it again.

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { babyCheck, babyTipText } from '../../src/domain/baby';
import type { BabyReview, Recipe } from '../../src/domain/types';
import { getLanguage, setLanguage } from '../../src/i18n';
import { DEFAULT_MODEL, dollars, type BatchInfo, type Effort, type Usage } from './claude';
import type { BankRow } from './retag';

// ---------- What Claude is asked ----------

export const BABY_SYSTEM = `You review recipes for Already Dinner, a cooking app, for its "Baby-friendly" label.

Baby-friendly means a family can cook the dish and share it with a baby who is 6 months or older and already eats solid food, with at most small changes to the baby's portion. One label covers babies and toddlers, so judge for the youngest: a baby of 6 to 12 months who eats soft, mashed or finger foods.

The app's own rules have already read this recipe and passed it. They look for honey, hot chili and hot sauces, alcohol and caffeine, whole nuts, popcorn and other choking hazards, raw fish and raw-egg sauces, fish high in mercury, desserts, more than a little added sugar or salty sauce, salty processed meat, and salads of raw leaves. They let through a little plain chili powder (less than ½ teaspoon a serving, in American and Mexican dishes with nothing else hot), with a tip to set the baby's portion aside before it goes in: say no when that can't be done or the dish is hot anyway. Word rules miss things, so read the whole recipe, steps included, the way a pediatric dietitian would.

Say it isn't baby-friendly (babyFriendly: false) when no small change to the baby's portion makes it suitable. For example:
- heat or strong spice runs through the whole dish and can't be kept out of the baby's portion;
- the whole dish is very salty or sweet: a cured, brined or smoked main, a salty broth or sauce everything cooks in, a sugary glaze;
- something unsafe for babies is in every bite: honey, raw or undercooked meat, fish or egg, unpasteurized cheese, alcohol that isn't cooked off;
- the texture is a choking risk that cutting, mashing or shredding can't fix;
- it's a dessert, a sweet treat, a drink or a snack food rather than a meal or a side.

Otherwise say it is (babyFriendly: true). Small changes are fine: taking the baby's portion out before the salt, sauce or spice goes in, leaving off a topping, cooking an egg through, cutting, mashing or shredding. Common allergens (egg, dairy, peanut, tree nuts, sesame, wheat, soy, fish, shellfish) are not a reason to say no: pediatricians suggest offering them early, one new food at a time, and the app already lists them.

Then write up to three tips for the baby's portion that the app doesn't already give (the app's tips for this recipe come with it). Good tips are specific to this dish and easy to follow: when to take the baby's portion out, what to leave off it, how to make it soft enough or easy to hold, like "Take the baby's portion out before you stir in the lime and cilantro." Write each as one short sentence to the parent, under 120 characters, in plain words. Don't repeat or reword the app's tips, don't mention allergens or ages, and make no health claims. No tip is better than a weak one: when the app's tips already cover it, return no tips. When babyFriendly is false, return no tips.

tipsEs has the same tips in Spanish as spoken in Mexico (jitomate, frijoles, cacahuate), in the same order.

why is one short sentence for the person who checks these reviews: the main reason for your answer.`;

export const BabyReplySchema = z.object({
  babyFriendly: z
    .boolean()
    .describe('true if a baby 6 months or older who already eats solids can share this dish, with at most small changes to their portion'),
  why: z.string().describe('one short sentence: the main reason for the answer'),
  tips: z.array(z.string()).describe("0 to 3 short tips for the baby's portion that the app doesn't already give, in English; none when babyFriendly is false"),
  tipsEs: z.array(z.string()).describe('the same tips in Spanish as spoken in Mexico, in the same order'),
});
export type BabyReply = z.infer<typeof BabyReplySchema>;

/** The recipe as Claude reads it, with the tips the app already shows for it (in English). */
export function babyPrompt(r: Recipe): string {
  const was = getLanguage();
  setLanguage('en');
  let appTips: string[];
  try {
    appTips = babyCheck(r).tips.map(babyTipText);
  } finally {
    setLanguage(was);
  }
  return [
    `Recipe: ${r.title}${r.servings ? ` (serves ${r.servings})` : ''}`,
    '',
    'Ingredients:',
    ...r.ingredients.map((i) => `- ${i.amount ? `${i.amount} ` : ''}${i.name}${i.optional ? ' (optional)' : ''}`),
    '',
    'Steps:',
    ...r.steps.map((s, n) => `${n + 1}. ${s}`),
    '',
    appTips.length
      ? `The app already shows these tips for the baby's portion:\n${appTips.map((x) => `- ${x}`).join('\n')}`
      : 'The app shows no tips for this recipe.',
  ].join('\n');
}

// ---------- What comes back ----------

/** At most this many tips, each at most this long: longer ones are dropped, not cut. */
export const MAX_TIPS = 3;
export const MAX_TIP_CHARS = 160;

export interface BabyVerdict {
  ok: boolean;
  why: string;
  tips: string[];
  tipsEs: string[];
}

/** What came back for one recipe. `id` is the bank id (custom_id until a batch is matched up). */
export type BabyOutcome = (
  | { id: string; ok: true; verdict: BabyVerdict }
  | { id: string; ok: false; error: string; retry: boolean }
) & { usage?: Usage };

/**
 * Tidy a reply: tips only with a "yes", at most MAX_TIPS, and only in pairs. If the
 * English and Spanish lists don't line up, there are no tips: a tip shown in one
 * language and missing in the other would be worse than none.
 */
export function verdictFromReply(reply: BabyReply): BabyVerdict {
  const clean = (xs: string[]) => xs.map((x) => x.replace(/\s+/g, ' ').trim());
  const en = clean(reply.tips);
  const es = clean(reply.tipsEs);
  const fits = (x: string) => x.length > 0 && x.length <= MAX_TIP_CHARS;
  const pairs = reply.babyFriendly && en.length === es.length ? en.map((x, i) => [x, es[i]] as const).filter(([a, b]) => fits(a) && fits(b)) : [];
  const kept = pairs.slice(0, MAX_TIPS);
  return { ok: reply.babyFriendly, why: reply.why.trim(), tips: kept.map(([a]) => a), tipsEs: kept.map(([, b]) => b) };
}

/** Read a finished message as a review. */
export function babyOutcomeFromMessage(
  id: string,
  msg: Pick<Anthropic.Message, 'content' | 'stop_reason'> & { usage?: { input_tokens: number; output_tokens: number }; model?: string },
): BabyOutcome {
  const out = readReview(id, msg);
  return msg.usage ? { ...out, usage: { input: msg.usage.input_tokens, output: msg.usage.output_tokens, model: msg.model ?? DEFAULT_MODEL } } : out;
}

function readReview(id: string, msg: Pick<Anthropic.Message, 'content' | 'stop_reason'>): BabyOutcome {
  if (msg.stop_reason === 'refusal') return { id, ok: false, error: 'declined by a safety check', retry: true };
  if (msg.stop_reason === 'max_tokens') return { id, ok: false, error: 'ran out of room (max_tokens)', retry: true };
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { id, ok: false, error: 'reply was not JSON', retry: true };
  }
  const parsed = BabyReplySchema.safeParse(json);
  if (!parsed.success) return { id, ok: false, error: `reply didn't match the review shape: ${parsed.error.issues[0]?.message ?? ''}`, retry: true };
  return { id, ok: true, verdict: verdictFromReply(parsed.data) };
}

/** The review as the app stores it in the recipe. The reason stays here, for people. */
export function toBabyReview(v: BabyVerdict): BabyReview {
  return v.ok && v.tips.length ? { ok: true, tips: v.tips, tipsEs: v.tipsEs } : { ok: v.ok };
}

// ---------- Which recipe a review is for ----------

/**
 * A fingerprint of what the review read. When a recipe changes after its review,
 * the review no longer applies: it isn't loaded, and the recipe is reviewed again.
 */
export function recipeSig(r: Recipe): string {
  const what = {
    title: r.title,
    servings: r.servings ?? null,
    ingredients: r.ingredients.map((i) => [i.name, i.amount ?? '', !!i.optional]),
    steps: r.steps,
  };
  return createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 16);
}

/** Batch custom_ids are at most 64 characters; a few bank ids are longer. */
export function customIdFor(id: string): string {
  if (/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return id;
  const hash = createHash('sha256').update(id).digest('hex').slice(0, 10);
  return `${id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 53)}-${hash}`;
}

/** One recipe to review. */
export interface BabyItem {
  id: string;
  title: string;
  sig: string;
  recipe: Recipe;
}

// ---------- Files ----------

export interface BabyBatch {
  id: string;
  createdAt: string;
  items: { id: string; title: string; sig: string }[];
  collected: boolean;
}

/** One received review, as stored. */
export type BabyLine = BabyOutcome & { title: string; sig: string; at: string; via: 'batch' | 'sample' };

export interface BabyStore {
  readBatches(): BabyBatch[];
  writeBatches(b: BabyBatch[]): void;
  append(lines: BabyLine[]): void;
  read(): BabyLine[];
  writeReview(text: string): void;
}

export function babyFileStore(dir: string): BabyStore {
  mkdirSync(dir, { recursive: true });
  const path = (name: string) => join(dir, name);
  return {
    readBatches: () => (existsSync(path('baby-batches.json')) ? (JSON.parse(readFileSync(path('baby-batches.json'), 'utf8')) as BabyBatch[]) : []),
    writeBatches: (b) => writeFileSync(path('baby-batches.json'), `${JSON.stringify(b, null, 2)}\n`),
    append(lines) {
      if (lines.length) appendFileSync(path('baby.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    },
    read() {
      if (!existsSync(path('baby.jsonl'))) return [];
      return readFileSync(path('baby.jsonl'), 'utf8')
        .split('\n')
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l) as BabyLine);
    },
    writeReview: (text) => writeFileSync(path('baby-review.md'), text),
  };
}

/** In-memory store for tests. */
export function babyMemoryStore(): BabyStore & { review?: string } {
  let batches: BabyBatch[] = [];
  const lines: BabyLine[] = [];
  const store: BabyStore & { review?: string } = {
    readBatches: () => structuredClone(batches),
    writeBatches: (b) => {
      batches = structuredClone(b);
    },
    append: (ls) => {
      lines.push(...structuredClone(ls));
    },
    read: () => structuredClone(lines),
    writeReview: (text) => {
      store.review = text;
    },
  };
  return store;
}

/** The latest review per recipe. */
export function latestReviews(lines: BabyLine[]): Map<string, BabyLine> {
  const m = new Map<string, BabyLine>();
  for (const l of lines) m.set(l.id, l);
  return m;
}

// ---------- Claude ----------

/** Everything the review needs from Claude. Tests use a fake. */
export interface BabyClient {
  reviewNow(item: BabyItem): Promise<BabyOutcome>;
  submitBatch(items: BabyItem[]): Promise<string>;
  batchInfo(id: string): Promise<BatchInfo>;
  /** Results by custom_id (customIdFor), in any order. */
  batchResults(id: string): AsyncIterable<BabyOutcome>;
}

/** Room for the thinking plus a short reply. Tokens are paid for as used, not as allowed. */
const BABY_MAX_TOKENS = 16000;

/** The system prompt is the same for every recipe: cache it. */
const SYSTEM = [{ type: 'text' as const, text: BABY_SYSTEM, cache_control: { type: 'ephemeral' as const } }];

export function anthropicBabyClient(opts: { model?: string; effort?: Effort } = {}): BabyClient {
  const client = new Anthropic();
  const model = opts.model ?? DEFAULT_MODEL;
  const effort = opts.effort ?? 'medium';
  return {
    async reviewNow(item) {
      const stream = client.beta.messages.stream({
        model,
        max_tokens: BABY_MAX_TOKENS,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: SYSTEM,
        output_config: { effort, format: betaZodOutputFormat(BabyReplySchema) },
        messages: [{ role: 'user', content: babyPrompt(item.recipe) }],
      });
      const msg = await stream.finalMessage();
      return babyOutcomeFromMessage(item.id, msg as unknown as Anthropic.Message);
    },

    async submitBatch(items) {
      const format = zodOutputFormat(BabyReplySchema);
      const batch = await client.messages.batches.create({
        requests: items.map((it) => ({
          custom_id: customIdFor(it.id),
          params: {
            model,
            max_tokens: BABY_MAX_TOKENS,
            system: SYSTEM,
            output_config: { effort, format },
            messages: [{ role: 'user', content: babyPrompt(it.recipe) }],
          },
        })),
      });
      return batch.id;
    },

    async batchInfo(id) {
      const b = await client.messages.batches.retrieve(id);
      return { id: b.id, status: b.processing_status, counts: b.request_counts };
    },

    async *batchResults(id) {
      for await (const r of await client.messages.batches.results(id)) {
        switch (r.result.type) {
          case 'succeeded':
            yield babyOutcomeFromMessage(r.custom_id, r.result.message);
            break;
          case 'errored': {
            const e = r.result.error.error;
            yield { id: r.custom_id, ok: false, error: `${e.type}: ${e.message}`, retry: e.type !== 'invalid_request_error' };
            break;
          }
          case 'canceled':
            yield { id: r.custom_id, ok: false, error: 'canceled', retry: true };
            break;
          case 'expired':
            yield { id: r.custom_id, ok: false, error: 'expired before it ran', retry: true };
            break;
        }
      }
    },
  };
}

// ---------- Steps ----------

type Log = (msg: string) => void;
const now = () => new Date().toISOString();

/** Recipes sent in a batch that hasn't been collected yet. */
function pendingIds(store: BabyStore): Set<string> {
  return new Set(store.readBatches().filter((b) => !b.collected).flatMap((b) => b.items.map((i) => i.id)));
}

/**
 * Which published recipes to review: the ones the rules pass (a review can't add the
 * label, only take it away or add tips), without a review in the bank, not reviewed
 * here already in their current form, and not waiting in a batch. With `retry`, also
 * the ones whose last try failed.
 */
export function babyQueue(rows: BankRow[], store: BabyStore, opts: { retry?: boolean; ids?: string[]; limit?: number } = {}): BabyItem[] {
  const latest = latestReviews(store.read());
  const pending = pendingIds(store);
  const want = opts.ids?.length ? new Set(opts.ids) : undefined;
  const out: BabyItem[] = [];
  for (const row of rows) {
    const r = row.recipe;
    if (want && !want.has(row.id)) continue;
    if (r.baby || pending.has(row.id) || !babyCheck(r).rulesOk) continue;
    const sig = recipeSig(r);
    const last = latest.get(row.id);
    if (last && last.sig === sig && (last.ok || !opts.retry || !last.retry)) continue;
    out.push({ id: row.id, title: r.title, sig, recipe: r });
  }
  return opts.limit !== undefined ? out.slice(0, opts.limit) : out;
}

/** `n` items spread evenly through the list, so a sample sees more than one corner of the bank. */
export function spread<T>(items: T[], n: number): T[] {
  if (n >= items.length) return items;
  if (n <= 0) return [];
  const step = items.length / n;
  return Array.from({ length: n }, (_, i) => items[Math.floor(i * step)]);
}

/** Review a few recipes right now (standard price), to read them and measure tokens before a batch. */
export async function babySampleStep(store: BabyStore, client: BabyClient, items: BabyItem[], log: Log = () => {}): Promise<BabyLine[]> {
  const lines: BabyLine[] = [];
  for (const it of items) {
    log(`Reviewing "${it.title}"…`);
    const o = await client.reviewNow(it);
    const line: BabyLine = { ...o, id: it.id, title: it.title, sig: it.sig, at: now(), via: 'sample' };
    store.append([line]);
    lines.push(line);
    log(line.ok ? `  ${line.verdict.ok ? 'yes' : 'no'}: ${line.verdict.why}${line.verdict.tips.length ? ` (${line.verdict.tips.length} tips)` : ''}` : `  failed: ${line.error}`);
  }
  return lines;
}

/** Send recipes as one batch (half price). */
export async function babySubmitStep(store: BabyStore, client: BabyClient, items: BabyItem[]): Promise<string | undefined> {
  if (!items.length) return undefined;
  const id = await client.submitBatch(items);
  const record: BabyBatch = { id, createdAt: now(), items: items.map(({ id: rid, title, sig }) => ({ id: rid, title, sig })), collected: false };
  store.writeBatches([...store.readBatches(), record]);
  return id;
}

/**
 * Fetch the results of finished batches. A collected batch whose results aren't
 * here (a wiped machine) is downloaded again: Anthropic keeps them for 29 days.
 */
export async function babyCollectStep(store: BabyStore, client: BabyClient, log: Log = () => {}): Promise<{ collected: number; waiting: number }> {
  const batches = store.readBatches();
  const have = new Set(store.read().map((l) => l.id));
  let collected = 0;
  let waiting = 0;
  for (const b of batches) {
    if (b.collected && b.items.some((i) => have.has(i.id))) continue;
    if (b.collected) log(`Batch ${b.id}: results missing here; downloading them again.`);
    const info = await client.batchInfo(b.id);
    if (info.status !== 'ended') {
      waiting += 1;
      log(`Batch ${b.id}: still running (${info.counts.processing} left, ${info.counts.succeeded} done).`);
      continue;
    }
    const byCustomId = new Map(b.items.map((i) => [customIdFor(i.id), i]));
    const lines: BabyLine[] = [];
    for await (const o of client.batchResults(b.id)) {
      const item = byCustomId.get(o.id);
      if (!item) continue;
      lines.push({ ...o, id: item.id, title: item.title, sig: item.sig, at: now(), via: 'batch' });
    }
    store.append(lines);
    b.collected = true;
    store.writeBatches(batches);
    collected += lines.length;
    log(`Batch ${b.id}: ${lines.filter((l) => l.ok).length} reviewed, ${lines.filter((l) => !l.ok).length} failed.`);
  }
  return { collected, waiting };
}

/** What the reviews really cost so far, and the average per review of `model`. */
export function babySpending(store: BabyStore, model?: string): {
  calls: number;
  usd: number;
  unpriced: number;
  perReview?: { input: number; output: number };
} {
  let calls = 0, usd = 0, unpriced = 0, okCalls = 0, okIn = 0, okOut = 0;
  for (const l of store.read()) {
    if (!l.usage) continue;
    calls += 1;
    const d = dollars(l.usage, l.usage.model, l.via === 'batch');
    if (d === undefined) unpriced += 1;
    else usd += d;
    if (l.ok && (!model || l.usage.model === model)) {
      okCalls += 1;
      okIn += l.usage.input;
      okOut += l.usage.output;
    }
  }
  const perReview = okCalls ? { input: Math.round(okIn / okCalls), output: Math.round(okOut / okCalls) } : undefined;
  return { calls, usd, unpriced, perReview };
}

/**
 * Planning guess per review before a sample has run: about 1,000 tokens of
 * instructions plus the recipe in, and thinking plus a short reply out. On the high
 * side; a sample replaces it with real counts.
 */
export const BABY_GUESS = { input: 2000, output: 1500 };

/** Dollars for `n` reviews, from measured tokens per review or the planning guess. */
export function babyEstimateUsd(n: number, opts: { batch: boolean; model?: string; perReview?: { input: number; output: number } }): number | undefined {
  const per = opts.perReview ?? BABY_GUESS;
  return dollars({ input: per.input * n, output: per.output * n }, opts.model ?? DEFAULT_MODEL, opts.batch);
}

// ---------- The report ----------

/** baby-review.md: every review, "no" first, for a person to read before loading. */
export function babyReviewText(store: BabyStore): string {
  const latest = [...latestReviews(store.read()).values()].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const done = latest.filter((l): l is BabyLine & { ok: true; verdict: BabyVerdict } => l.ok);
  const no = done.filter((l) => !l.verdict.ok);
  const yesTips = done.filter((l) => l.verdict.ok && l.verdict.tips.length);
  const yesPlain = done.filter((l) => l.verdict.ok && !l.verdict.tips.length);
  const failed = latest.filter((l): l is BabyLine & { ok: false; error: string } => !l.ok);
  const name = (l: BabyLine) => `**${l.title}** (\`${l.id}\`)`;
  return [
    '# Baby-friendly review',
    '',
    `- Reviewed: ${done.length} recipes. Yes: ${done.length - no.length} (${yesTips.length} with tips). No: ${no.length}.`,
    `- Failed (no usable reply): ${failed.length}. Try them again with \`baby --submit --retry\` (or \`--sample\`).`,
    '',
    'A "no" takes the Baby-friendly label off the recipe in the app. A "yes" leaves it to the rules, and its tips',
    'show in the recipe\'s "For the baby" note. Nothing reaches phones until `baby --load --yes`.',
    '',
    `## No (${no.length})`,
    '',
    ...(no.length ? no.map((l) => `- ${name(l)}: ${l.verdict.why}`) : ['None.']),
    '',
    `## Yes, with tips (${yesTips.length})`,
    '',
    ...(yesTips.length
      ? yesTips.flatMap((l) => [`- ${name(l)}`, ...l.verdict.tips.map((tip, i) => `  - ${tip} / ${l.verdict.tipsEs[i]}`)])
      : ['None.']),
    '',
    `## Yes, no tips (${yesPlain.length})`,
    '',
    ...(yesPlain.length ? yesPlain.map((l) => `- ${name(l)}: ${l.verdict.why}`) : ['None.']),
    '',
    `## Failed (${failed.length})`,
    '',
    ...(failed.length ? failed.map((l) => `- ${name(l)}: ${l.error}`) : ['None.']),
    '',
  ].join('\n');
}

// ---------- Loading into the bank ----------

/** A published row as the load step needs it: when it last changed, to never write over a newer edit. */
export type LiveRow = BankRow & { updated_at: string };

export interface BabyWrite {
  id: string;
  title: string;
  updatedAt: string;
  /** The recipe as read, with the review added. */
  recipe: Recipe;
}

export interface BabyLoadPlan {
  write: BabyWrite[];
  /** The bank already has this review. */
  same: number;
  /** Changed since the review: not loaded. The next `baby --submit` reviews them again. */
  changed: { id: string; title: string }[];
  /** Reviewed here but not published now (retired, or gone). */
  missing: number;
}

const sameReview = (a: BabyReview | undefined, b: BabyReview) => JSON.stringify(a ?? null) === JSON.stringify(b);

/** What `--load` would write: the latest good review of every published recipe, if the recipe is still the one reviewed. */
export function babyLoadPlan(rows: LiveRow[], store: BabyStore): BabyLoadPlan {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const plan: BabyLoadPlan = { write: [], same: 0, changed: [], missing: 0 };
  for (const l of latestReviews(store.read()).values()) {
    if (!l.ok) continue;
    const row = byId.get(l.id);
    if (!row) {
      plan.missing += 1;
      continue;
    }
    if (recipeSig(row.recipe) !== l.sig) {
      plan.changed.push({ id: l.id, title: row.recipe.title });
      continue;
    }
    const review = toBabyReview(l.verdict);
    if (sameReview(row.recipe.baby, review)) {
      plan.same += 1;
      continue;
    }
    plan.write.push({ id: l.id, title: row.recipe.title, updatedAt: row.updated_at, recipe: { ...row.recipe, baby: review } });
  }
  plan.write.sort((a, b) => a.id.localeCompare(b.id));
  return plan;
}

/** Writes one review into the bank. False when the row changed after it was read, or isn't published. */
export interface BabyTable {
  setBaby(w: BabyWrite): Promise<boolean>;
}

/** Write the planned reviews. Rows edited since they were read are left alone and counted. */
export async function babyLoadStep(plan: BabyLoadPlan, table: BabyTable, log: Log = () => {}): Promise<{ written: number; skipped: string[] }> {
  let written = 0;
  const skipped: string[] = [];
  for (const [i, w] of plan.write.entries()) {
    if (await table.setBaby(w)) written += 1;
    else skipped.push(w.id);
    if ((i + 1) % 100 === 0) log(`  ${i + 1} of ${plan.write.length}…`);
  }
  return { written, skipped };
}
