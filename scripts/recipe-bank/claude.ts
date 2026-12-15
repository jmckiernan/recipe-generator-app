// Claude calls for the recipe bank generator.
// - plan rounds and samples: direct requests (with refusal fallback, like the app's server)
// - the full run: the Message Batches API (half price; results within 24 hours, usually 1)
// Credentials: `ant auth login` or ANTHROPIC_API_KEY (the SDK finds either).

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { GeneratedSetSchema, PlanRoundSchema, type Brief, type GeneratedSet, type PlannedDish } from './schema';
import { PLAN_SYSTEM, planPrompt, recipePrompt, systemFor } from './prompts';
import type { Targets } from './coverage';

export const DEFAULT_MODEL = 'claude-opus-5-5';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** Tokens one dish really used, from the API's reply. */
export interface Usage {
  input: number;
  output: number;
  model: string;
}

/** What came back for one dish. */
export type SetOutcome = (
  | { slug: string; ok: true; set: GeneratedSet }
  | { slug: string; ok: false; error: string; retry: boolean }
) & { usage?: Usage };

export interface BatchInfo {
  id: string;
  status: 'in_progress' | 'canceling' | 'ended';
  counts: { processing: number; succeeded: number; errored: number; canceled: number; expired: number };
}

/** Everything the generator needs from Claude. Tests use a fake. */
export interface ModelClient {
  planRound(args: { count: number; needed: Targets; existingTitles: string[] }): Promise<PlannedDish[]>;
  writeNow(brief: Brief): Promise<SetOutcome>;
  submitBatch(briefs: Brief[]): Promise<string>;
  batchInfo(id: string): Promise<BatchInfo>;
  batchResults(id: string): AsyncIterable<SetOutcome>;
}

const RECIPE_MAX_TOKENS = 32000;

/** Read a finished message as a recipe set. */
export function outcomeFromMessage(
  slug: string,
  msg: Pick<Anthropic.Message, 'content' | 'stop_reason'> & { usage?: { input_tokens: number; output_tokens: number }; model?: string },
): SetOutcome {
  const out = readSet(slug, msg);
  return msg.usage ? { ...out, usage: { input: msg.usage.input_tokens, output: msg.usage.output_tokens, model: msg.model ?? DEFAULT_MODEL } } : out;
}

function readSet(slug: string, msg: Pick<Anthropic.Message, 'content' | 'stop_reason'>): SetOutcome {
  if (msg.stop_reason === 'refusal') return { slug, ok: false, error: 'declined by a safety check', retry: true };
  if (msg.stop_reason === 'max_tokens') return { slug, ok: false, error: 'ran out of room (max_tokens)', retry: true };
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { slug, ok: false, error: 'reply was not JSON', retry: true };
  }
  const parsed = GeneratedSetSchema.safeParse(withContains(json));
  if (!parsed.success) return { slug, ok: false, error: `reply didn't match the recipe shape: ${parsed.error.issues[0]?.message ?? ''}`, retry: true };
  return { slug, ok: true, set: parsed.data };
}

/**
 * Replies from before ingredients had `contains` (a batch downloaded again on a new
 * machine) read as containing nothing extra, so they still parse.
 */
function withContains(json: unknown): unknown {
  if (!json || typeof json !== 'object') return json;
  for (const part of ['recipe', 'quick', 'highProtein']) {
    const r = (json as Record<string, { ingredients?: unknown } | null | undefined>)[part];
    if (!r || !Array.isArray(r.ingredients)) continue;
    for (const ing of r.ingredients) if (ing && typeof ing === 'object' && !('contains' in ing)) (ing as { contains: string[] }).contains = [];
  }
  return json;
}

export function anthropicClient(opts: { model?: string; effort?: Effort } = {}): ModelClient {
  const client = new Anthropic();
  const model = opts.model ?? DEFAULT_MODEL;
  const effort = opts.effort ?? 'high';

  return {
    async planRound(args) {
      // Streaming: the SDK refuses a non-streaming request with this much room
      // ("may take longer than 10 minutes"). The final message is parsed the same way.
      const stream = client.beta.messages.stream({
        model,
        // Room for the thinking plus a round of dishes; a round that still runs
        // out is retried smaller by planStep.
        max_tokens: 32000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: PLAN_SYSTEM,
        output_config: { effort: 'medium', format: betaZodOutputFormat(PlanRoundSchema) },
        messages: [{ role: 'user', content: planPrompt(args) }],
      });
      const response = await stream.finalMessage();
      // What the round cost, so a planning run's spend is visible (recipe calls are logged in generated.jsonl).
      const { input_tokens: input, output_tokens: output } = response.usage;
      const usd = dollars({ input, output }, response.model ?? model, false);
      console.log(`  (round used ${input} input / ${output} output tokens${usd === undefined ? '' : `, about $${usd.toFixed(2)}`})`);
      if (response.stop_reason === 'refusal') throw new Error('Planning request was declined by a safety check.');
      if (!response.parsed_output) throw new Error(`Couldn't read the plan (stop_reason: ${response.stop_reason}).`);
      return response.parsed_output.dishes;
    },

    async writeNow(brief) {
      // Streaming: a set of three recipes with thinking can take a few minutes.
      const stream = client.beta.messages.stream({
        model,
        max_tokens: RECIPE_MAX_TOKENS,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: systemFor(brief),
        output_config: { effort, format: betaZodOutputFormat(GeneratedSetSchema) },
        messages: [{ role: 'user', content: recipePrompt(brief) }],
      });
      const msg = await stream.finalMessage();
      return outcomeFromMessage(brief.slug, msg as unknown as Anthropic.Message);
    },

    async submitBatch(briefs) {
      const format = zodOutputFormat(GeneratedSetSchema);
      const batch = await client.messages.batches.create({
        requests: briefs.map((b) => ({
          custom_id: b.slug,
          params: {
            model,
            max_tokens: RECIPE_MAX_TOKENS,
            system: systemFor(b),
            output_config: { effort, format },
            messages: [{ role: 'user', content: recipePrompt(b) }],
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
            yield outcomeFromMessage(r.custom_id, r.result.message);
            break;
          case 'errored': {
            const e = r.result.error.error;
            yield { slug: r.custom_id, ok: false, error: `${e.type}: ${e.message}`, retry: e.type !== 'invalid_request_error' };
            break;
          }
          case 'canceled':
            yield { slug: r.custom_id, ok: false, error: 'canceled', retry: true };
            break;
          case 'expired':
            yield { slug: r.custom_id, ok: false, error: 'expired before it ran', retry: true };
            break;
        }
      }
    },
  };
}

/** Dollars per million tokens [input, output], standard (not batch) prices. */
export const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};

/** Planning guess per dish: ~1,500 input and ~8,000 output tokens (three recipes plus thinking at high effort). */
const GUESS = { input: 1500, output: 8000 };

export function dollars(tokens: { input: number; output: number }, model: string, batch: boolean): number | undefined {
  const p = PRICES[model];
  if (!p) return undefined;
  return ((tokens.input * p[0] + tokens.output * p[1]) / 1_000_000) * (batch ? 0.5 : 1);
}

/** Dollars for `dishes` more dishes, from measured tokens per dish or the planning guess. */
export function estimateUsd(
  dishes: number,
  opts: { batch: boolean; model?: string; perDish?: { input: number; output: number } },
): number | undefined {
  const per = opts.perDish ?? GUESS;
  return dollars({ input: per.input * dishes, output: per.output * dishes }, opts.model ?? DEFAULT_MODEL, opts.batch);
}

/** Headroom on a budget check: some dishes run longer than the sample average. */
export const BUDGET_MARGIN = 1.2;

/**
 * Can `count` more requests, estimated at `estimate` dollars, be sent after `spent`
 * without going over `budget`? Checked with BUDGET_MARGIN headroom, because a batch
 * can't be stopped halfway. When not, how many would fit.
 */
export function budgetCheck(spent: number, estimate: number, count: number, budget: number): { ok: true } | { ok: false; fits: number } {
  if (spent + estimate * BUDGET_MARGIN <= budget) return { ok: true };
  return { ok: false, fits: Math.max(0, Math.floor((budget - spent) / ((estimate * BUDGET_MARGIN) / count))) };
}

/**
 * Cost to show before spending: measured tokens per dish when samples have run,
 * otherwise the planning guess. Batches are half price.
 */
export function estimateCost(
  dishes: number,
  opts: { batch: boolean; model?: string; perDish?: { input: number; output: number } },
): string {
  const model = opts.model ?? DEFAULT_MODEL;
  const per = opts.perDish ?? GUESS;
  const usd = dollars({ input: per.input * dishes, output: per.output * dishes }, model, opts.batch);
  const basis = opts.perDish ? 'from your samples' : 'a high guess until you run a sample';
  return usd === undefined ? `cost unknown for ${model}` : `about $${usd.toFixed(2)}, ${basis}`;
}
