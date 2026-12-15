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
//
// Admin → AI can also pick the model and effort for each AI feature (app_settings
// 'ai_models', server/settings.ts). A choice made there wins over these variables
// (a picked model without an effort gets the usual effort for that model, not
// AI_EFFORT_*); a feature left on "Server default" follows them.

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

/** The admin's choice for one feature (Admin → AI); a missing part follows the server's default. */
export interface ModelOverride {
  model?: string;
  effort?: Effort;
}

/**
 * The model and effort for a group of features: the admin's choice for the feature
 * when there is one, else the environment, else the defaults. A model the server
 * can't price is ignored (server/settings.ts only lets AI_MODEL_CHOICES through anyway).
 */
export function aiModelFor(task: AiTask, env: Env = process.env, override?: ModelOverride): AiModelChoice {
  const varName = task === 'recipes' ? 'AI_MODEL_RECIPES' : 'AI_MODEL_READING';
  let model = DEFAULT_MODEL;
  for (const name of ['AI_MODEL', varName]) {
    const v = env[name]?.trim();
    if (!v) continue;
    if (isPricedModel(v)) model = v;
    else warnOnce(`${name}="${v.slice(0, 40)}" is not a model this server can price (server/aiCost.ts); using ${model}`);
  }
  // A model picked in Admin → AI replaces the server's setting for that feature, effort
  // included: the pick's effort, or the usual one for that model.
  const chosen = override?.model && isPricedModel(override.model) ? override.model : undefined;
  if (chosen) model = chosen;
  const effortVar = task === 'recipes' ? 'AI_EFFORT_RECIPES' : 'AI_EFFORT_READING';
  const e = env[effortVar]?.trim().toLowerCase();
  let effort: Effort = task === 'recipes' && isHaiku(model) ? 'medium' : 'low';
  if (override?.effort && (EFFORTS as readonly string[]).includes(override.effort)) {
    effort = override.effort;
  } else if (e && !chosen) {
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
