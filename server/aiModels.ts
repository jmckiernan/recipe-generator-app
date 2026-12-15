// Which Claude model (and effort) each AI feature uses.
//
// Everything defaults to Claude Haiku 5.5: about 40x cheaper than Opus 5.5
// ($0.10 / $0.50 per million tokens in / out, against $4 / $20), so a request
// costs a fraction of a cent. Two settings move a group of features to another
// model without a code change (Netlify → Environment variables, Functions scope):
//
//   AI_MODEL_RECIPES   recipe ideas and finding recipes on your sites
//   AI_MODEL_READING   receipts, food photos, typed or spoken lists, video captions
//   AI_MODEL           both groups at once (the two above win over it)
//
// e.g. AI_MODEL_RECIPES=claude-sonnet-5-5 for richer recipe ideas at ~20x the cost.
// Only models in MODEL_PRICES (server/aiCost.ts) are accepted, so every request
// can be priced; anything else is ignored with a warning.
//
// AI_EFFORT_RECIPES / AI_EFFORT_READING (low, medium, high) override the effort.
// The defaults are low for reading, and for recipes medium on Haiku (it costs
// little there and helps with the allergy, time and must-use rules) and low on
// the bigger models.

import type Anthropic from '@anthropic-ai/sdk';
import { isPricedModel } from './aiCost.js';

export type AiTask = 'recipes' | 'reading';
export type Effort = 'low' | 'medium' | 'high';

export const DEFAULT_MODEL = 'claude-haiku-5-5';
const EFFORTS: readonly Effort[] = ['low', 'medium', 'high'];

export interface AiModelChoice {
  model: string;
  effort: Effort;
}

type Env = Record<string, string | undefined>;

const warned = new Set<string>();
function warnOnce(msg: string) {
  if (warned.has(msg)) return;
  warned.add(msg);
  console.warn(msg);
}

/** The model and effort for a group of features, from the environment or the defaults. */
export function aiModelFor(task: AiTask, env: Env = process.env): AiModelChoice {
  const varName = task === 'recipes' ? 'AI_MODEL_RECIPES' : 'AI_MODEL_READING';
  let model = DEFAULT_MODEL;
  for (const name of ['AI_MODEL', varName]) {
    const v = env[name]?.trim();
    if (!v) continue;
    if (isPricedModel(v)) model = v;
    else warnOnce(`${name}="${v.slice(0, 40)}" is not a model this server can price (server/aiCost.ts); using ${model}`);
  }
  const effortVar = task === 'recipes' ? 'AI_EFFORT_RECIPES' : 'AI_EFFORT_READING';
  const e = env[effortVar]?.trim().toLowerCase();
  let effort: Effort = task === 'recipes' && isHaiku(model) ? 'medium' : 'low';
  if (e) {
    if ((EFFORTS as readonly string[]).includes(e)) effort = e as Effort;
    else warnOnce(`${effortVar}="${e.slice(0, 20)}" should be low, medium or high; using ${effort}`);
  }
  return { model, effort };
}

const isHaiku = (model: string) => model.startsWith('claude-haiku');

/**
 * Server-side fallback when a safety check declines a request: the API retries on
 * another model in the same call. Claude Haiku 5.5 has no fallback (sending one is
 * pointless at best and an error at worst), so it gets none.
 */
export function fallbackParams(model: string): {
  betas?: Anthropic.Beta.AnthropicBeta[];
  fallbacks?: 'default';
} {
  return isHaiku(model) ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };
}
