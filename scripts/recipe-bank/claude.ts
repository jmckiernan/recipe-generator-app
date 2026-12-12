// Claude calls for the recipe bank generator.
// - plan rounds and samples: direct requests (with refusal fallback, like the app's server)
// - the full run: the Message Batches API (half price; results within 24 hours, usually 1)
// Credentials: `ant auth login` or ANTHROPIC_API_KEY (the SDK finds either).

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { GeneratedSetSchema, PlanRoundSchema, type Brief, type GeneratedSet, type PlannedDish } from './schema';
import { PLAN_SYSTEM, RECIPE_SYSTEM, planPrompt, recipePrompt } from './prompts';
import type { Targets } from './coverage';

export const DEFAULT_MODEL = 'claude-opus-5-5';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** What came back for one dish. */
export type SetOutcome = { slug: string; ok: true; set: GeneratedSet } | { slug: string; ok: false; error: string; retry: boolean };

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
export function outcomeFromMessage(slug: string, msg: Pick<Anthropic.Message, 'content' | 'stop_reason'>): SetOutcome {
  if (msg.stop_reason === 'refusal') return { slug, ok: false, error: 'declined by a safety check', retry: true };
  if (msg.stop_reason === 'max_tokens') return { slug, ok: false, error: 'ran out of room (max_tokens)', retry: true };
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { slug, ok: false, error: 'reply was not JSON', retry: true };
  }
  const parsed = GeneratedSetSchema.safeParse(json);
  if (!parsed.success) return { slug, ok: false, error: `reply didn't match the recipe shape: ${parsed.error.issues[0]?.message ?? ''}`, retry: true };
  return { slug, ok: true, set: parsed.data };
}

export function anthropicClient(opts: { model?: string; effort?: Effort } = {}): ModelClient {
  const client = new Anthropic();
  const model = opts.model ?? DEFAULT_MODEL;
  const effort = opts.effort ?? 'high';

  return {
    async planRound(args) {
      const response = await client.beta.messages.parse({
        model,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: PLAN_SYSTEM,
        output_config: { effort: 'medium', format: betaZodOutputFormat(PlanRoundSchema) },
        messages: [{ role: 'user', content: planPrompt(args) }],
      });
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
        system: RECIPE_SYSTEM,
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
            system: RECIPE_SYSTEM,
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

/**
 * Rough cost, to show before spending. Assumes ~1,500 input and ~8,000 output
 * tokens per dish (three recipes plus thinking at high effort), at Claude Opus 5.5
 * prices ($4 / $20 per million tokens), halved for batches.
 */
export function estimateCost(dishes: number, opts: { batch: boolean; model?: string }): string {
  const known = (opts.model ?? DEFAULT_MODEL) === DEFAULT_MODEL;
  const perDish = (1500 * 4 + 8000 * 20) / 1_000_000;
  const usd = dishes * perDish * (opts.batch ? 0.5 : 1);
  return known ? `about $${usd.toFixed(2)}` : `unknown for this model (about $${usd.toFixed(2)} at Claude Opus 5.5 prices)`;
}
