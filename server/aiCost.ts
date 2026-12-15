// What an AI request costs, roughly: used by Admin → Stats (estimated spend) and by
// the app-wide daily AI spending cap (Admin → AI & costs, server/settings.ts).

/**
 * List price of the model the server uses for AI requests (claude-opus-5-5,
 * server/core.ts), in US dollars per million tokens.
 */
export const AI_PRICE_USD_PER_MTOK = { input: 4, output: 20 } as const;

/**
 * A typical AI request, in tokens: the prompt (profile, foods, instructions, or a
 * photo) and the answer (thinking plus one or more recipes as JSON). A rough
 * middle between a short "ideas" call and a long recipe or photo call.
 */
export const AI_TOKENS_PER_REQUEST_ESTIMATE = { input: 3_000, output: 2_500 } as const;

/**
 * Estimated cost of one AI request in US dollars:
 * (3,000 × $4 + 2,500 × $20) / 1,000,000 = $0.062.
 * An estimate for spotting trends, not a bill: check the Claude Console for real spend.
 */
export const EST_AI_COST_PER_REQUEST_USD =
  (AI_TOKENS_PER_REQUEST_ESTIMATE.input * AI_PRICE_USD_PER_MTOK.input + AI_TOKENS_PER_REQUEST_ESTIMATE.output * AI_PRICE_USD_PER_MTOK.output) /
  1_000_000;

/** Estimated dollars for a number of AI requests, rounded to the cent. */
export function estimateAiCostUsd(requests: number, perRequest = EST_AI_COST_PER_REQUEST_USD): number {
  return Math.round(Math.max(0, requests) * perRequest * 100) / 100;
}

/**
 * How many AI requests a day fit in a daily budget, by the same estimate.
 * 0 = no cap. Any budget allows at least one request.
 */
export function dailyRequestCap(budgetUsd: number, perRequest = EST_AI_COST_PER_REQUEST_USD): number {
  if (!(budgetUsd > 0) || !(perRequest > 0)) return 0;
  // A hair of slack so $31 / $0.062 is 500, not 499.999….
  return Math.max(1, Math.floor(budgetUsd / perRequest + 1e-9));
}
