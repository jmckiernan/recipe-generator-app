// What each AI request really costs, worked out from the token counts Claude
// sends back with every answer (response.usage), not from a guess.
//
// - priceOf / usageOf: dollars for one Claude answer, from list prices.
// - AiTally: adds up every Claude call one app request makes (finding recipes
//   on your sites can take several), including calls that failed.
// - AiLedger: where the total goes. The hosted app writes one row per request
//   to public.ai_calls (migration 0013_ai_calls.sql); the local server prints a line.
//
// Prices are Anthropic's standard list prices (not batch), US dollars per million
// tokens. Update MODEL_PRICES when prices change or a new model is added.

import { APIConnectionTimeoutError } from '@anthropic-ai/sdk';
import { supabaseHeaders } from './limits.js';

// ---------- Prices ----------

export interface Rates {
  input: number;
  output: number;
  /** Reading a cached prompt. */
  cacheRead: number;
  /** Writing the cache, 5-minute and 1-hour lifetimes. */
  cacheWrite5m: number;
  cacheWrite1h: number;
}

export interface ModelPrice extends Rates {
  /** A second rate card for prompts longer than `overTokens` (Claude Haiku 5.5). */
  long?: Rates & { overTokens: number };
}

/** Cache writes cost 1.25x (5 minutes) or 2x (1 hour) the input rate. */
const rates = (input: number, output: number, cacheRead = input / 10): Rates => ({
  input,
  output,
  cacheRead,
  cacheWrite5m: input * 1.25,
  cacheWrite1h: input * 2,
});

export const MODEL_PRICES: Record<string, ModelPrice> = {
  'claude-haiku-5-5': { ...rates(0.1, 0.5), long: { ...rates(0.5, 2.5), overTokens: 100_000 } },
  'claude-sonnet-5-5': rates(2, 10, 0.1),
  'claude-opus-5-5': rates(4, 20, 0.2),
  // Models a refused request can fall back to (Sonnet 5.5 and Opus 5.5 send fallbacks: 'default').
  'claude-sonnet-5': rates(2, 10),
  'claude-opus-5': rates(5, 25),
  'claude-opus-4-8': rates(5, 25),
};

/** For a model missing from the table: priced high so a gap overstates cost rather than hiding it. */
const UNKNOWN_MODEL_PRICE: ModelPrice = rates(5, 25);

/** Anthropic's web search tool: $10 per 1,000 searches, whatever the model. */
export const WEB_SEARCH_USD = 0.01;

export const isPricedModel = (model: string) => Object.hasOwn(MODEL_PRICES, model);

// ---------- One Claude answer ----------

/** The usage fields we read (the shape of Anthropic's `usage` and its `iterations` entries). */
interface TokenCounts {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
}

interface UsageLike extends TokenCounts {
  /** One entry per model attempt (fallbacks, server-side tool loops); when present, the full bill. */
  iterations?: (TokenCounts & { model?: string | null })[] | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
}

/** Enough of a Claude response to price it. */
export interface PricedResponse {
  model?: string | null;
  usage?: UsageLike | null;
}

export interface AiUsage {
  /** Every model that ran, in order of first use. */
  models: string[];
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
  costUsd: number;
  /** Claude calls that answered. */
  calls: number;
  /** Claude calls that threw (timeouts, errors): their cost, if any, is unknown. */
  failedCalls: number;
  /** A model that ran isn't in MODEL_PRICES, so its cost is a high guess. */
  unpriced: boolean;
}

export const emptyUsage = (): AiUsage => ({
  models: [],
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  webSearches: 0,
  costUsd: 0,
  calls: 0,
  failedCalls: 0,
  unpriced: false,
});

const n = (x: number | null | undefined) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, x) : 0);

function costOfCounts(model: string, c: TokenCounts): { usd: number; unpriced: boolean } {
  const price = MODEL_PRICES[model];
  const input = n(c.input_tokens);
  const read = n(c.cache_read_input_tokens);
  const write = n(c.cache_creation_input_tokens);
  const write1h = Math.min(write, n(c.cache_creation?.ephemeral_1h_input_tokens));
  const write5m = write - write1h;
  const card = price ?? UNKNOWN_MODEL_PRICE;
  const r = card.long && input + read + write > card.long.overTokens ? card.long : card;
  const usd =
    (input * r.input + n(c.output_tokens) * r.output + read * r.cacheRead + write5m * r.cacheWrite5m + write1h * r.cacheWrite1h) / 1_000_000;
  return { usd, unpriced: !price };
}

/**
 * Tokens and dollars for one Claude answer. When `usage.iterations` is there it
 * is the bill (each model attempt and server-side tool turn, at that model's
 * price); otherwise the top-level counts are, at the model that answered.
 * `requestedModel` stands in when the answer doesn't name its model.
 */
export function usageOf(res: PricedResponse, requestedModel: string): AiUsage {
  const out = emptyUsage();
  out.calls = 1;
  const u = res.usage;
  const answered = res.model || requestedModel;
  const parts: { model: string; counts: TokenCounts }[] =
    u?.iterations && u.iterations.length > 0
      ? u.iterations.map((it) => ({ model: it.model || answered, counts: it }))
      : u
        ? [{ model: answered, counts: u }]
        : [];
  if (parts.length === 0) out.models = [answered];
  for (const { model, counts } of parts) {
    if (!out.models.includes(model)) out.models.push(model);
    const { usd, unpriced } = costOfCounts(model, counts);
    out.costUsd += usd;
    out.unpriced ||= unpriced;
    out.inputTokens += n(counts.input_tokens);
    out.outputTokens += n(counts.output_tokens);
    out.cacheReadTokens += n(counts.cache_read_input_tokens);
    out.cacheWriteTokens += n(counts.cache_creation_input_tokens);
  }
  out.webSearches = n(u?.server_tool_use?.web_search_requests);
  out.costUsd += out.webSearches * WEB_SEARCH_USD;
  return out;
}

/** Two usages added together. */
export function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  return {
    models: [...a.models, ...b.models.filter((m) => !a.models.includes(m))],
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    webSearches: a.webSearches + b.webSearches,
    costUsd: a.costUsd + b.costUsd,
    calls: a.calls + b.calls,
    failedCalls: a.failedCalls + b.failedCalls,
    unpriced: a.unpriced || b.unpriced,
  };
}

// ---------- One app request (may be several Claude calls) ----------

export class AiTally {
  private total = emptyUsage();
  private timedOut = 0;

  /** Counts a Claude call: its answer's cost, or a failure if it threw. */
  async track<T extends PricedResponse>(model: string, call: Promise<T>): Promise<T> {
    let res: T;
    try {
      res = await call;
    } catch (e) {
      this.total = addUsage(this.total, { ...emptyUsage(), models: [model], failedCalls: 1 });
      if (e instanceof APIConnectionTimeoutError) this.timedOut += 1;
      throw e;
    }
    this.total = addUsage(this.total, usageOf(res, model));
    return res;
  }

  /**
   * Whether Claude may have done paid work for this request: a call answered
   * (even if the answer couldn't be used), or one ran out of time while Claude
   * was still writing. A call the API turned away (busy, an error) costs nothing.
   */
  mayHaveCost(): boolean {
    return this.total.calls > 0 || this.timedOut > 0;
  }

  /** Everything counted so far, or null if no Claude call was made. */
  summary(): AiUsage | null {
    return this.total.calls + this.total.failedCalls > 0 ? { ...this.total, models: [...this.total.models] } : null;
  }
}

// ---------- Where the numbers go ----------

export interface AiCallRecord {
  route: string;
  /** The HTTP status the app got back. */
  status: number;
  durationMs: number;
  usage: AiUsage;
}

export interface AiLedger {
  /** Never throws: a failure to record must not fail the request. */
  record(r: AiCallRecord): Promise<void>;
}

/** Round to a millionth of a dollar (the ai_calls column's precision). */
export const roundUsd = (usd: number) => Math.round(usd * 1e6) / 1e6;

/** One line per request, for the local server's terminal. */
export function consoleLedger(log: (line: string) => void = console.info): AiLedger {
  return {
    async record({ route, status, durationMs, usage: u }) {
      const searches = u.webSearches ? ` searches=${u.webSearches}` : '';
      const failed = u.failedCalls ? ` failed=${u.failedCalls}` : '';
      log(
        `[ai] ${route} ${status} ${u.models.join('+')} in=${u.inputTokens} out=${u.outputTokens}${searches}${failed} ` +
          `$${roundUsd(u.costUsd).toFixed(6)} ${Math.round(durationMs)}ms`,
      );
    },
  };
}

/** The row written to public.ai_calls. */
export function aiCallRow(userId: string, r: AiCallRecord) {
  const u = r.usage;
  return {
    user_id: userId,
    route: r.route.slice(0, 40),
    models: u.models.join(',').slice(0, 200),
    status: r.status,
    calls: u.calls,
    failed_calls: u.failedCalls,
    input_tokens: u.inputTokens,
    output_tokens: u.outputTokens,
    cache_read_tokens: u.cacheReadTokens,
    cache_write_tokens: u.cacheWriteTokens,
    web_searches: u.webSearches,
    cost_usd: roundUsd(u.costUsd),
    duration_ms: Math.max(0, Math.round(r.durationMs)),
  };
}

let warnedMissingTable = false;

/** Writes each request's cost to public.ai_calls with the server's secret key. */
export function supabaseAiLedger(url: string, key: string, userId: string, fetcher: typeof fetch = fetch): AiLedger {
  const endpoint = `${url.replace(/\/$/, '')}/rest/v1/ai_calls`;
  return {
    async record(r) {
      try {
        const res = await fetcher(endpoint, {
          method: 'POST',
          headers: { ...supabaseHeaders(key), prefer: 'return=minimal' },
          body: JSON.stringify(aiCallRow(userId, r)),
          signal: AbortSignal.timeout(4_000),
        });
        if (res.ok) return;
        const text = (await res.text()).slice(0, 200);
        // Before 0013_ai_calls.sql runs the table is missing: say so once, not on every request.
        if (res.status === 404 || text.includes('PGRST205') || text.includes('42P01')) {
          if (!warnedMissingTable) console.warn('ai cost: public.ai_calls is missing; run supabase/migrations/0013_ai_calls.sql');
          warnedMissingTable = true;
          return;
        }
        console.error(`ai cost: could not record (${res.status}): ${text}`);
      } catch (e) {
        console.error('ai cost: could not record', e instanceof Error ? e.message : e);
      }
    },
  };
}
