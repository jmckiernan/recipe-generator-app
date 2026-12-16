// The generator's steps. Each takes its outside world (Claude, files, Supabase)
// as an argument, so tests can run the whole flow with fakes.

import { BUILTIN_RECIPES } from '../../src/data/recipes';
import { addRound, countPlan, describeCounts, remaining, slugify, targetsFor, timeBucket, titleKey } from './coverage';
import { applyChanges, editsBySlug } from './edits';
import { dishFromAiDraft } from './fromAi';
import { budgetCheck, dollars, type ModelClient, type SetOutcome } from './claude';
import type { Brief, PlannedDish } from './schema';
import type { GeneratedLine, Store } from './store';
import type { BankTable } from './supabase';
import { validateSet, type BankEntry, type SetResult } from './validate';

type Log = (msg: string) => void;
const now = () => new Date().toISOString();

/** Dishes asked for per planning call. Bigger rounds risk a reply cut off mid-list. */
export const DEFAULT_PLAN_ROUND = 20;
const MIN_PLAN_ROUND = 5;

/** Grow the plan to `total` dishes, a round at a time. Safe to re-run: it continues where it left off. */
export async function planStep(
  store: Store,
  model: ModelClient,
  opts: { total: number; round?: number; maxRounds?: number; log?: Log },
): Promise<Brief[]> {
  const log = opts.log ?? (() => {});
  let round = opts.round ?? DEFAULT_PLAN_ROUND;
  const targets = targetsFor(opts.total);
  let plan = store.readPlan()?.briefs ?? [];
  const builtinTitles = BUILTIN_RECIPES.map((r) => r.title);
  let stalls = 0;
  let failures = 0;
  for (let i = 0; i < (opts.maxRounds ?? 60) && plan.length < opts.total; i += 1) {
    const count = Math.min(round, opts.total - plan.length);
    const needed = remaining(targets, countPlan(plan));
    log(`Planning ${count} more dishes (${plan.length}/${opts.total} so far)…`);
    let dishes: PlannedDish[];
    try {
      dishes = await model.planRound({ count, needed, existingTitles: [...builtinTitles, ...plan.map((b) => b.title)] });
    } catch (e) {
      // Usually a reply cut off mid-list. Ask for fewer dishes rather than give up;
      // what's planned so far is already saved.
      failures += 1;
      if (failures >= 3) throw e;
      round = Math.max(MIN_PLAN_ROUND, Math.floor(count / 2));
      log(`  that round failed (${e instanceof Error ? e.message : String(e)}); trying ${round} at a time`);
      continue;
    }
    failures = 0;
    const r = addRound(plan, dishes, targets, builtinTitles);
    plan = r.plan;
    store.writePlan({ total: opts.total, briefs: plan });
    log(`  added ${r.added}, skipped ${r.skipped.length}${r.skipped.length ? ` (${summarizeSkips(r.skipped)})` : ''}`);
    stalls = r.added === 0 ? stalls + 1 : 0;
    if (stalls >= 3) {
      log('Three rounds added nothing; stopping. Check plan.json, or re-run to keep trying.');
      break;
    }
  }
  return plan;
}

/** A simple plan has no share targets: report its mix instead (ingredient counts first). */
export function simpleCoverageReport(briefs: Brief[], total: number): string {
  const tally = (key: (b: Brief) => string) => {
    const m = new Map<string, number>();
    for (const b of briefs) m.set(key(b), (m.get(key(b)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const pct = (n: number) => `${Math.round((n / Math.max(1, briefs.length)) * 100)}%`;
  const line = (label: string, rows: [string, number][], showPct = false) =>
    `${label}: ${rows.map(([k, n]) => `${k} ${n}${showPct ? ` (${pct(n)})` : ''}`).join(', ')}`;
  const timeLabel: Record<string, string> = { '15': '15 min or less', '30': '16-30 min', '45': '31-45 min', '60+': 'over 45 min' };
  return [
    `${briefs.length} of ${total} simple dishes planned`,
    line('Ingredients that count', tally((b) => `${b.simple!.ingredients.length}-ingredient`).sort((a, b) => parseInt(a[0]) - parseInt(b[0])), true),
    line('Meal', tally((b) => b.meal), true),
    line('Main protein', tally((b) => b.protein)),
    line('Total minutes', tally((b) => timeLabel[timeBucket(b.minutes)])),
    line('Cuisines', tally((b) => b.cuisine)),
    `With a brand tip: ${briefs.filter((b) => Object.keys(b.simple!.brands ?? {}).length).length}; with an optional garnish: ${briefs.filter((b) => b.simple!.optional).length}`,
  ].join('\n');
}

function summarizeSkips(skips: { why: string }[]): string {
  const counts = new Map<string, number>();
  for (const s of skips) counts.set(s.why, (counts.get(s.why) ?? 0) + 1);
  return [...counts].map(([why, n]) => `${n} ${why}`).join('; ');
}

export function coverageReport(briefs: Brief[], total: number): string {
  if (briefs.length && briefs.every((b) => b.simple)) return simpleCoverageReport(briefs, total);
  const t = targetsFor(total);
  const have = countPlan(briefs);
  const rows = <K extends string>(label: string, target: Record<K, number>, got: Record<K, number>) =>
    [`${label}:`, ...(Object.keys(target) as K[]).map((k) => `  ${k.padEnd(10)} ${String(got[k]).padStart(4)} / ${target[k]}`)].join('\n');
  const cuisines = new Map<string, number>();
  for (const b of briefs) cuisines.set(b.cuisine, (cuisines.get(b.cuisine) ?? 0) + 1);
  return [
    `${briefs.length} of ${total} dishes planned`,
    rows('Meal', t.meal, have.meal),
    rows('Main protein', t.protein, have.protein),
    rows('Total minutes (≤15, 16-30, 31-45, over 45)', t.time, have.time),
    `Cuisines: ${[...cuisines].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c} ${n}`).join(', ')}`,
    `Still needed:\n${describeCounts(remaining(t, have))}`,
  ].join('\n');
}

/**
 * What the Claude calls really cost so far, from the token counts each reply
 * reported (generated.jsonl), and the average per finished dish.
 */
export function spending(store: Store, model?: string): {
  calls: number;
  input: number;
  output: number;
  usd: number;
  unpriced: number;
  perDish?: { input: number; output: number };
} {
  let calls = 0, input = 0, output = 0, usd = 0, unpriced = 0, okCalls = 0, okIn = 0, okOut = 0;
  for (const l of store.readGenerated()) {
    if (!l.usage) continue;
    calls += 1;
    input += l.usage.input;
    output += l.usage.output;
    const d = dollars(l.usage, l.usage.model, l.via === 'batch');
    if (d === undefined) unpriced += 1;
    else usd += d;
    // Per-dish average only from the model asked about: models use different amounts of tokens.
    if (l.ok && (!model || l.usage.model === model)) {
      okCalls += 1;
      okIn += l.usage.input;
      okOut += l.usage.output;
    }
  }
  const perDish = okCalls ? { input: Math.round(okIn / okCalls), output: Math.round(okOut / okCalls) } : undefined;
  return { calls, input, output, usd, unpriced, perDish };
}

/** The latest result per dish. */
export function latestBySlug(lines: GeneratedLine[]): Map<string, GeneratedLine> {
  const m = new Map<string, GeneratedLine>();
  for (const l of lines) m.set(l.slug, l);
  return m;
}

/** Dishes waiting on a batch that hasn't been collected yet. */
function pendingSlugs(store: Store): Set<string> {
  return new Set(store.readBatches().filter((b) => !b.collected).flatMap((b) => b.slugs));
}

/** Which dishes to send next: never generated, or (with retry) failed or rejected last time. */
export function dishesToSend(store: Store, opts: { retry?: boolean; limit?: number; slugs?: string[] } = {}): Brief[] {
  const plan = store.readPlan()?.briefs ?? [];
  if (opts.slugs?.length) {
    const want = new Set(opts.slugs);
    return plan.filter((b) => want.has(b.slug));
  }
  const latest = latestBySlug(store.readGenerated());
  const pending = pendingSlugs(store);
  const out = plan.filter((b) => {
    if (pending.has(b.slug)) return false;
    const l = latest.get(b.slug);
    if (!l) return true;
    if (!opts.retry) return false;
    if (!l.ok) return l.retry;
    return validateSet(b, l.set).rejected.length > 0;
  });
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/** What submit sends: the dishes still to write, only those named (if any), at most limit. */
export function submitList(toWrite: Brief[], only?: string[], limit?: number): Brief[] {
  const want = only?.length ? new Set(only) : undefined;
  const out = want ? toWrite.filter((b) => want.has(b.slug)) : toWrite;
  return limit ? out.slice(0, limit) : out;
}

/** Write a few dishes right now (not batched), to check quality before the full run. */
export async function sampleStep(store: Store, model: ModelClient, briefs: Brief[], log: Log = () => {}): Promise<SetResult[]> {
  const results: SetResult[] = [];
  for (const b of briefs) {
    log(`Writing "${b.title}"…`);
    const outcome = await model.writeNow(b);
    store.appendGenerated([{ ...outcome, at: now(), via: 'sample' }]);
    if (outcome.ok) {
      const r = validateSet(b, outcome.set);
      results.push(r);
      log(r.rejected.length ? `  rejected: ${r.rejected.join('; ')}` : `  ok: ${r.entries.map((e) => e.id).join(', ')}${r.notes.length ? ` (notes: ${r.notes.join('; ')})` : ''}`);
    } else {
      log(`  failed: ${outcome.error}`);
    }
  }
  buildStep(store);
  return results;
}

/** Send dishes as one batch. */
export async function submitStep(store: Store, model: ModelClient, briefs: Brief[]): Promise<string | undefined> {
  if (!briefs.length) return undefined;
  const id = await model.submitBatch(briefs);
  store.writeBatches([...store.readBatches(), { id, createdAt: now(), slugs: briefs.map((b) => b.slug), collected: false }]);
  return id;
}

/** Fetch results of finished batches, then rebuild the output files. */
export async function collectStep(store: Store, model: ModelClient, log: Log = () => {}): Promise<{ collected: number; waiting: number }> {
  const batches = store.readBatches();
  let collected = 0;
  let waiting = 0;
  // Results live in generated.jsonl. If that file was lost (a wiped machine) but
  // batches.json survived, download a collected batch again: Anthropic keeps
  // batch results for 29 days.
  const have = new Set(store.readGenerated().map((l) => l.slug));
  for (const b of batches) {
    if (b.collected && b.slugs.some((s) => have.has(s))) continue;
    if (b.collected) log(`Batch ${b.id}: results missing here; downloading them again.`);
    const info = await model.batchInfo(b.id);
    if (info.status !== 'ended') {
      waiting += 1;
      log(`Batch ${b.id}: still running (${info.counts.processing} left, ${info.counts.succeeded} done).`);
      continue;
    }
    const lines: GeneratedLine[] = [];
    for await (const o of model.batchResults(b.id)) lines.push({ ...o, at: now(), via: 'batch' } as SetOutcome & GeneratedLine);
    store.appendGenerated(lines);
    b.collected = true;
    // A batch recorded without its dishes would look missing every time and be
    // downloaded again on every pass; note them now that we know.
    if (!b.slugs.length) b.slugs = [...new Set(lines.map((l) => l.slug))];
    store.writeBatches(batches);
    collected += lines.length;
    log(`Batch ${b.id}: ${lines.filter((l) => l.ok).length} written, ${lines.filter((l) => !l.ok).length} failed.`);
  }
  buildStep(store);
  return { collected, waiting };
}

export interface BuildSummary {
  dishes: number;
  kept: number;
  quick: number;
  highProtein: number;
  rejected: number;
  failed: number;
  notGenerated: number;
  /** Dishes with hand corrections from edits.json applied. */
  edited: number;
}

/** Turn the latest results into bank.jsonl, report.md and review.md. */
export function buildStep(store: Store): BuildSummary {
  const plan = store.readPlan();
  const briefs = plan?.briefs ?? [];
  const latest = latestBySlug(store.readGenerated());
  const edits = editsBySlug(store.readEdits());
  const entries: BankEntry[] = [];
  const rejected: { b: Brief; why: string[] }[] = [];
  const failed: { b: Brief; why: string }[] = [];
  const notes: { b: Brief; notes: string[] }[] = [];
  const kept: { b: Brief; r: SetResult }[] = [];
  let notGenerated = 0;
  let edited = 0;

  for (const b of briefs) {
    const l = latest.get(b.slug);
    if (!l) {
      notGenerated += 1;
      continue;
    }
    if (!l.ok) {
      failed.push({ b, why: l.error });
      continue;
    }
    // Hand corrections apply only to the result they were written against.
    const mine = edits.get(b.slug) ?? [];
    const current = mine.filter((e) => e.base === l.at);
    let set = l.set;
    try {
      for (const e of current) set = applyChanges(set, e.changes);
    } catch (err) {
      rejected.push({ b, why: [`a hand edit in edits.json doesn't apply: ${(err as Error).message}`] });
      continue;
    }
    if (current.length) edited += 1;
    const r = validateSet(b, set);
    if (mine.length > current.length) {
      r.notes.push(`${mine.length - current.length} hand edit(s) in edits.json left out: they were for an earlier result than the one from ${l.at}`);
    }
    if (r.rejected.length) rejected.push({ b, why: r.rejected });
    else {
      entries.push(...r.entries);
      kept.push({ b, r });
    }
    if (r.notes.length) notes.push({ b, notes: r.notes });
  }

  store.writeText('bank.jsonl', entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : ''));

  const summary: BuildSummary = {
    dishes: briefs.length,
    kept: kept.length,
    quick: entries.filter((e) => e.variant === 'quick').length,
    highProtein: entries.filter((e) => e.variant === 'high-protein').length,
    rejected: rejected.length,
    failed: failed.length,
    notGenerated,
    edited,
  };
  const keptBriefs = kept.map((k) => k.b);
  store.writeText(
    'report.md',
    [
      '# Recipe bank report',
      '',
      `- Planned dishes: ${summary.dishes}`,
      `- Kept: ${summary.kept} recipes, plus ${summary.quick} quick and ${summary.highProtein} high-protein versions (${entries.length} rows in bank.jsonl)`,
      `- Rejected by the checks: ${summary.rejected}`,
      `- Failed (no usable reply): ${summary.failed}`,
      `- Not generated yet: ${summary.notGenerated}`,
      `- Hand-corrected (edits.json): ${summary.edited}`,
      '',
      'Retry rejected and failed dishes with `submit --retry` (or `sample --retry`).',
      '',
      '## Rejected',
      '',
      ...(rejected.length ? rejected.map(({ b, why }) => `- **${b.title}** (\`${b.slug}\`): ${why.join('; ')}`) : ['None.']),
      '',
      '## Failed',
      '',
      ...(failed.length ? failed.map(({ b, why }) => `- **${b.title}** (\`${b.slug}\`): ${why}`) : ['None.']),
      '',
      '## Notes (versions dropped, things to look at)',
      '',
      ...(notes.length ? notes.map(({ b, notes: n }) => `- **${b.title}** (\`${b.slug}\`): ${n.join('; ')}`) : ['None.']),
      '',
      '## Coverage of kept recipes',
      '',
      '```',
      plan ? coverageReport(keptBriefs, plan.total) : '',
      '```',
      '',
    ].join('\n'),
  );
  store.writeText('review.md', reviewText(kept));
  return summary;
}

function reviewText(kept: { b: Brief; r: SetResult }[]): string {
  const block = (e: BankEntry) => {
    const r = e.recipe;
    const n = r.nutrition;
    return [
      `### ${r.title}${e.variant ? ` _(${e.variant} version)_` : ''}`,
      '',
      `\`${e.id}\` · ${r.minutes} min (${r.activeMinutes ?? '?'} hands-on) · serves ${r.servings} · ${r.cuisine ?? ''} · ${n ? `${n.kcal} kcal, ${n.protein} g protein, ${n.carbs} g carbs, ${n.fat} g fat` : ''}`,
      `Tags: ${r.tags.join(', ')}`,
      '',
      ...r.ingredients.map(
        (i) =>
          `- ${i.amount ? `${i.amount} ` : ''}${i.name}${i.optional ? ' (optional)' : ''}${i.brand ? ` · try ${i.brand}` : ''}${i.contains?.length ? ` · contains ${i.contains.join(', ')}` : ''}`,
      ),
      '',
      ...r.steps.map((s, idx) => `${idx + 1}. ${s}`),
      '',
    ].join('\n');
  };
  return [
    '# Recipe bank: review copy',
    '',
    `${kept.length} recipes. Each is followed by its quick and high-protein versions when it has them.`,
    '',
    ...kept.map(({ b, r }) =>
      [
        `## ${b.title}`,
        '',
        `${b.simple ? `${b.simple.ingredients.length} ingredients: ${b.simple.ingredients.join(', ')} · ` : ''}${b.meal} · ${b.protein} · ${timeBucket(b.minutes)} min bucket · ${b.idea}`,
        '',
        ...r.entries.map(block),
      ].join('\n'),
    ),
  ].join('\n');
}

export function readBank(store: Store): BankEntry[] {
  return (store.readText('bank.jsonl') ?? '')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as BankEntry);
}

/**
 * Put bank.jsonl into Supabase as drafts. New rows are added; drafts are
 * updated; published or retired rows are left alone unless updatePublished
 * (then their recipe changes, and phones get the edit on their next check).
 */
export async function loadStep(
  store: Store,
  table: BankTable,
  opts: { updatePublished?: boolean; origin?: string; slugs?: string[] } = {},
): Promise<{ inserted: number; updated: number; skipped: number; replaced: number }> {
  // slugs: only these dishes and their versions, leaving every other row alone.
  const only = opts.slugs?.length ? new Set(opts.slugs) : undefined;
  const entries = readBank(store).filter((e) => !only || only.has(e.variant_of ?? e.id));
  const status = await table.statuses(entries.map((e) => e.id));
  const origin = opts.origin ?? 'generated';
  // Main recipes first: versions point at them.
  const ordered = [...entries.filter((e) => !e.variant_of), ...entries.filter((e) => e.variant_of)];
  const fresh = ordered.filter((e) => !status.has(e.id));
  let updated = 0;
  let skipped = 0;
  await table.insert(fresh.filter((e) => !e.variant_of).map((entry) => ({ entry, origin })));
  await table.insert(fresh.filter((e) => e.variant_of).map((entry) => ({ entry, origin })));
  for (const e of ordered) {
    const s = status.get(e.id);
    if (!s) continue;
    if (s === 'draft' || opts.updatePublished) {
      await table.updateRecipe(e);
      updated += 1;
    } else skipped += 1;
  }
  // Dishes imported from AI requests are now in the bank properly: drop the rough drafts.
  const loaded = new Set(entries.map((e) => e.id));
  const replacedDrafts = (store.readPlan()?.briefs ?? []).filter((b) => b.fromDraft && loaded.has(b.slug)).map((b) => b.fromDraft!);
  const replaced = replacedDrafts.length ? await table.deleteDrafts(replacedDrafts) : 0;
  return { inserted: fresh.length, updated, skipped, replaced };
}

/**
 * Add recipes people asked the app's AI for (saved as drafts by the server) to
 * the plan, oldest first, skipping dishes already in the bank, built in or
 * planned. The next `submit` writes them as full bank recipes. Free: no Claude call.
 * `inBank` lists the drafts skipped because the bank or the app already has the
 * dish: they'll never be needed, so the caller may delete them.
 */
export async function importAiStep(
  store: Store,
  table: BankTable,
  opts: { limit?: number } = {},
): Promise<{ added: Brief[]; repeats: number; broken: number; inBank: string[] }> {
  const plan = store.readPlan() ?? { total: 0, briefs: [] };
  const rows = await table.allRows();
  // In the bank: anything but the rough AI-request drafts themselves. Retired dishes
  // count too: someone took them out on purpose.
  const live = rows.filter((r) => !(r.status === 'draft' && r.origin === 'ai-request'));
  const known = new Set([...live.map((r) => titleKey(r.title)), ...BUILTIN_RECIPES.map((r) => titleKey(r.title))].filter(Boolean));
  const keys = new Set([...known, ...plan.briefs.map((b) => titleKey(b.title))]);
  const imported = new Set(plan.briefs.map((b) => b.fromDraft).filter(Boolean));
  // A new dish needs an id the bank doesn't use, for itself and for its versions.
  const taken = new Set([...plan.briefs.map((b) => b.slug), ...rows.map((r) => r.id)]);
  const free = (slug: string) => !taken.has(slug) && !taken.has(`${slug}-quick`) && !taken.has(`${slug}-high-protein`);
  const added: Brief[] = [];
  const inBank: string[] = [];
  let repeats = 0;
  let broken = 0;
  for (const d of await table.aiDrafts()) {
    if (opts.limit !== undefined && added.length >= opts.limit) break;
    if (imported.has(d.id)) continue;
    const dish = dishFromAiDraft(d);
    if (!dish) {
      broken += 1;
      continue;
    }
    const key = titleKey(dish.title);
    if (keys.has(key)) {
      repeats += 1;
      if (known.has(key)) inBank.push(d.id);
      continue;
    }
    const base = slugify(dish.title);
    let slug = base;
    for (let n = 2; !free(slug); n += 1) slug = `${base.slice(0, 56)}-${n}`;
    taken.add(slug);
    keys.add(key);
    added.push({ ...dish, slug });
  }
  if (added.length) {
    const briefs = [...plan.briefs, ...added];
    store.writePlan({ total: Math.max(plan.total, briefs.length), briefs });
  }
  return { added, repeats, broken, inBank };
}

/** Publish drafts: the given ids, or every generated draft. */
export async function publishStep(table: BankTable, ids?: string[]): Promise<number> {
  const list = ids?.length ? ids : await table.drafts('generated');
  return table.publish(list);
}

/** How often the weekly run sends one dish: a first try and one retry. */
export const WEEKLY_TRIES = 2;

export interface WeeklyOptions {
  /** Most new dishes to take from AI requests in one run, oldest first. */
  limit?: number;
  /** Most this run may spend, in dollars (checked with BUDGET_MARGIN headroom before each batch). */
  budget: number;
  /** About what writing `n` dishes as a batch costs, in dollars; undefined if the model's price isn't known. */
  estimate: (n: number) => number | undefined;
  /** Stop waiting for batches after this long. Running again carries on. */
  waitMs: number;
  /** How often to check a running batch. */
  pollMs: number;
  sleep?: (ms: number) => Promise<void>;
  clock?: () => number;
  log?: Log;
}

export interface WeeklyResult {
  /** A batch was still running when the wait ran out: run `weekly` again to finish. */
  waiting: boolean;
  /** AI-request drafts deleted because the bank or the app already has the dish. */
  repeats: number;
  /** Dishes sent to Claude in this call, retries included. */
  sent: number;
  /** Dishes not sent because of the budget. Their drafts stay, for next week. */
  later: number;
  /** Dishes published, with the versions that passed. */
  published: { id: string; title: string; versions: ('quick' | 'high-protein')[] }[];
  /** Dishes that failed the checks on every try, or can't be retried. Their drafts are deleted. */
  dropped: { title: string; why: string }[];
  /** Dollars spent in this run so far. */
  usd: number;
}

/**
 * The weekly run: every dish people asked the AI for since last time is written in
 * full (checked nutrition, plus a 20-minute and a high-protein version where they
 * make sense), and the ones that pass the checks are published. One that fails is
 * tried once more; failing again, its draft is deleted. Drafts for dishes the bank
 * already has are deleted too.
 *
 * Works in a folder of its own and can be stopped: running it again carries on
 * (waits for the batch, loads, publishes) until the run finishes. The next call
 * after that starts a new run from a clean folder.
 */
export async function weeklyStep(store: Store, table: BankTable, model: ModelClient, opts: WeeklyOptions): Promise<WeeklyResult> {
  const log = opts.log ?? (() => {});
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const clock = opts.clock ?? Date.now;
  let state = store.readWeekly();
  if (!state && store.readPlan()) {
    throw new Error("This folder has a plan but isn't a weekly run's folder. Give `weekly` a folder of its own (the default is recipe-bank-weekly).");
  }
  let repeats = 0;
  if (!state || state.finishedAt) {
    store.clear();
    state = { startedAt: now() };
    store.writeWeekly(state);
    const imp = await importAiStep(store, table, { limit: opts.limit });
    repeats = imp.inBank.length ? await table.deleteDrafts(imp.inBank) : 0;
    log(
      `New run: ${imp.added.length} new dishes from AI requests` +
        `${repeats ? `; deleted ${repeats} drafts the bank already has` : ''}` +
        `${imp.broken ? `; ${imp.broken} drafts too broken to use` : ''}.`,
    );
  } else log(`Carrying on with the run started ${state.startedAt}.`);

  /** How many batches in this run held each dish. */
  const tries = () => {
    const n = new Map<string, number>();
    for (const b of store.readBatches()) for (const slug of b.slugs) n.set(slug, (n.get(slug) ?? 0) + 1);
    return n;
  };
  let sent = 0;
  const deadline = clock() + opts.waitMs;
  for (;;) {
    // First tries, and one more for a dish that failed or was rejected.
    const t = tries();
    const wanted = dishesToSend(store, { retry: true }).filter((b) => (t.get(b.slug) ?? 0) < WEEKLY_TRIES);
    let batch = wanted;
    if (wanted.length) {
      const est = opts.estimate(wanted.length);
      if (est === undefined) throw new Error("No known price for this model, so the budget can't be checked.");
      const check = budgetCheck(spending(store).usd, est, wanted.length, opts.budget);
      if (!check.ok) batch = wanted.slice(0, check.fits);
    }
    if (batch.length) {
      const id = await submitStep(store, model, batch);
      sent += batch.length;
      const over = wanted.length - batch.length;
      log(`Sent batch ${id} with ${batch.length} dishes${over ? ` (${over} more don't fit the $${opts.budget} budget)` : ''}.`);
    }
    // Results that came in can need a retry: go round again until nothing is sent or collected.
    let progressed = batch.length > 0;
    for (;;) {
      const { waiting, collected } = await collectStep(store, model, log);
      if (collected) progressed = true;
      if (!waiting) break;
      if (clock() >= deadline) {
        log('Stopped waiting. Run `weekly` again to carry on: the batch keeps running without us.');
        return { waiting: true, repeats, sent, later: 0, published: [], dropped: [], usd: spending(store).usd };
      }
      await sleep(opts.pollMs);
    }
    if (!progressed) break;
  }

  buildStep(store);
  const loaded = await loadStep(store, table);
  log(`Loaded ${loaded.inserted} new rows${loaded.replaced ? `, replacing ${loaded.replaced} AI-request drafts` : ''}.`);
  // Publish what passed: main recipes first, since a version points at its main recipe.
  const entries = readBank(store);
  const mains = entries.filter((e) => !e.variant_of);
  await table.publish(mains.map((e) => e.id));
  await table.publish(entries.filter((e) => e.variant_of).map((e) => e.id));
  // For the Baby-friendly review of just these: `baby --ids "$(cat <folder>/published.txt)"`.
  store.writeText('published.txt', entries.map((e) => e.id).join(','));
  const published = mains.map((m) => ({
    id: m.id,
    title: m.recipe.title,
    versions: entries.filter((e) => e.variant_of === m.id && e.variant).map((e) => e.variant!),
  }));

  // Dishes out of tries, or that can't be retried: give up on them and delete their drafts.
  const t = tries();
  const latest = latestBySlug(store.readGenerated());
  const dropped: { title: string; why: string; draft?: string }[] = [];
  let later = 0;
  for (const b of store.readPlan()?.briefs ?? []) {
    const l = latest.get(b.slug);
    const n = t.get(b.slug) ?? 0;
    if (!l) {
      if (!n) later += 1;
      continue;
    }
    if (!l.ok) {
      if (!l.retry || n >= WEEKLY_TRIES) dropped.push({ title: b.title, why: l.error, draft: b.fromDraft });
      continue;
    }
    const why = validateSet(b, l.set).rejected;
    if (why.length && n >= WEEKLY_TRIES) dropped.push({ title: b.title, why: why.join('; '), draft: b.fromDraft });
  }
  const gone = dropped.map((d) => d.draft).filter((id): id is string => !!id);
  if (gone.length) await table.deleteDrafts(gone);

  store.writeWeekly({ ...state, finishedAt: now() });
  return {
    waiting: false,
    repeats,
    sent,
    later,
    published,
    dropped: dropped.map(({ title, why }) => ({ title, why })),
    usd: spending(store).usd,
  };
}
