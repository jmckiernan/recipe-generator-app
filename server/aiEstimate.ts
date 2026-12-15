// Estimated AI cost, for when a request hasn't been measured: the daily chart in
// Admin → Overview, and the daily AI spending cap (Admin → AI) when today's
// measured spend in public.ai_calls can't be read. Measured costs are in aiCost.ts.
//
// (Kept apart from aiCost.ts because it needs DEFAULT_MODEL, and aiModels.ts
// already imports aiCost.ts.)

import { MODEL_PRICES } from './aiCost.js';
import { DEFAULT_MODEL } from './aiModels.js';

/**
 * List price of the model the AI features use by default (server/aiModels.ts),
 * in US dollars per million tokens.
 */
export const AI_PRICE_USD_PER_MTOK = { input: MODEL_PRICES[DEFAULT_MODEL].input, output: MODEL_PRICES[DEFAULT_MODEL].output } as const;

/**
 * A typical AI request, in tokens: the prompt (profile, foods, instructions, or a
 * photo) and the answer (thinking plus one or more recipes as JSON). A rough
 * middle between a short "ideas" call and a long recipe or photo call.
 */
export const AI_TOKENS_PER_REQUEST_ESTIMATE = { input: 3_000, output: 2_500 } as const;

/**
 * Estimated cost of one AI request in US dollars, on Claude Haiku 5.5:
 * (3,000 × $0.10 + 2,500 × $0.50) / 1,000,000 = $0.00155.
 * An estimate for spotting trends, not a bill: ai_calls has the measured cost.
 */
export const EST_AI_COST_PER_REQUEST_USD =
  (AI_TOKENS_PER_REQUEST_ESTIMATE.input * AI_PRICE_USD_PER_MTOK.input + AI_TOKENS_PER_REQUEST_ESTIMATE.output * AI_PRICE_USD_PER_MTOK.output) /
  1_000_000;

/** Estimated dollars for a number of AI requests, rounded to the cent. */
export function estimateAiCostUsd(requests: number, perRequest = EST_AI_COST_PER_REQUEST_USD): number {
  return Math.round(Math.max(0, requests) * perRequest * 100) / 100;
}

/**
 * How many AI requests a day fit in a daily budget, by the estimate above.
 * 0 = no cap. Any budget allows at least one request. The spending cap uses this
 * only when today's measured spend can't be read.
 */
export function dailyRequestCap(budgetUsd: number, perRequest = EST_AI_COST_PER_REQUEST_USD): number {
  if (!(budgetUsd > 0) || !(perRequest > 0)) return 0;
  // A hair of slack so $31 / $0.062 is 500, not 499.999….
  return Math.max(1, Math.floor(budgetUsd / perRequest + 1e-9));
}
