// Recipe bank generator. Run with:  npm run bank -- <command> [options]
//
//   plan      [--total 300] [--round 20] --yes   plan the dishes (Claude, about $1 per 100)
//   coverage                                     how the plan covers meals, proteins, times
//   cost                                         what's been spent, and the estimate for the rest
//   import-ai [--limit N]                        add dishes people asked the app's AI for (free)
//   sample    [--count 3 | --slugs a,b] [--retry] --yes
//                                                write a few dishes now, to check quality
//   submit    [--limit N | --slugs a,b] [--retry] [--budget 25] --yes
//                                                send the rest (or these dishes again) as a batch (half price);
//                                                --budget refuses if it could go over
//   collect   [--wait]                           fetch finished batches, rebuild the outputs
//   build                                        rebuild bank.jsonl / report.md / review.md
//   load      [--update-published] [--slugs a,b] put bank.jsonl in Supabase as drafts
//                                                (--slugs: only those dishes and their versions)
//   publish   [--ids a,b]                        publish drafts so phones download them
//   weekly    [--budget 10] [--limit N] [--wait-minutes 100] --yes
//                                                the weekly run: write every dish people asked the AI for
//                                                since last time, publish the ones that pass the checks
//                                                (own folder, default recipe-bank-weekly; run again to carry on)
//   retag    --dry-run [--json out.json]        list published rows that are wrongly 'quick' (reads only)
//   retag     --desserts [--dry-run]             tag published sweets 'dessert' (and 'baking'), not 'side'
//   baby                                         the one-time Baby-friendly review (baby.ts): what it
//                                                would review and cost. Then, one at a time:
//             --sample 10 --yes                  review a few now, to read them and measure the cost
//             --submit [--limit N] [--retry] [--budget 15] --yes
//                                                the rest as a batch (half price)
//             --collect [--wait]                 fetch finished batches, rebuild baby-review.md
//             --load [--yes]                     write the reviews into the published recipes
//
// Shared options: --dir recipe-bank  --model (default: DEFAULT_MODEL in claude.ts)  --effort high (baby: medium)
// Paid commands only print what they would do unless you add --yes.
//
// Credentials: Claude via `ant auth login` or ANTHROPIC_API_KEY. Supabase via
// SUPABASE_URL and SUPABASE_SECRET_KEY (import-ai, load, publish, weekly, retag and baby only).

import { anthropicClient, BUDGET_MARGIN, budgetCheck, DEFAULT_MODEL, estimateCost, estimateUsd, type Effort } from './claude';
import {
  coverageReport,
  buildStep,
  DEFAULT_PLAN_ROUND,
  collectStep,
  dishesToSend,
  importAiStep,
  loadStep,
  planStep,
  publishStep,
  sampleStep,
  spending,
  submitList,
  submitStep,
  weeklyStep,
  type WeeklyResult,
} from './run';
import { fileStore, memoryStore } from './store';
import { supabaseBabyTable, supabaseBankTable } from './supabase';
import { applySweetRetags, formatReport, formatSweetRetags, readPublished, retagReport, sweetRetags } from './retag';
import {
  anthropicBabyClient,
  babyCollectStep,
  babyEstimateUsd,
  babyFileStore,
  babyLoadPlan,
  babyLoadStep,
  babyQueue,
  babyReviewText,
  babySampleStep,
  babySpending,
  babySubmitStep,
  spread,
  type LiveRow,
} from './baby';
import { babyCheck } from '../../src/domain/baby';
import { writeFileSync } from 'node:fs';

function parseArgs(argv: string[]): { cmd: string; flags: Record<string, string | true> } {
  const [cmd = 'help', ...rest] = argv;
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i += 1;
    } else flags[key] = true;
  }
  return { cmd, flags };
}

const num = (v: string | true | undefined, d: number) => (typeof v === 'string' && Number.isFinite(Number(v)) ? Number(v) : d);
const list = (v: string | true | undefined) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);
const keepFiles = (dir: string) =>
  `Commit ${dir}/plan.json and ${dir}/batches.json now${dir === 'recipe-bank' ? '' : ' (git add -f: other folders are git-ignored)'}: ` +
  'with them, a wiped machine (like a restarted cloud session) can download the results again with `collect`.';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  const dir = typeof flags.dir === 'string' ? flags.dir : 'recipe-bank';
  const store = fileStore(dir);
  const model = typeof flags.model === 'string' ? flags.model : undefined;
  const effort = (typeof flags.effort === 'string' ? flags.effort : 'high') as Effort;
  const yes = flags.yes === true;
  const log = (m: string) => console.log(m);
  const claude = () => anthropicClient({ model, effort });
  const spent = () => {
    const s = spending(store);
    if (!s.calls) return 'Nothing spent yet.';
    const per = s.perDish ? ` Average per finished dish: ${s.perDish.input.toLocaleString()} input + ${s.perDish.output.toLocaleString()} output tokens.` : '';
    const unpriced = s.unpriced ? ` (${s.unpriced} calls on a model without a known price left out)` : '';
    return `Spent so far on recipes: about $${s.usd.toFixed(2)}${unpriced}, ${s.calls} calls.${per}`;
  };

  switch (cmd) {
    case 'plan': {
      const total = num(flags.total, store.readPlan()?.total ?? 300);
      const have = store.readPlan()?.briefs.length ?? 0;
      if (have >= total) {
        log(`The plan already has ${have} dishes.\n\n${coverageReport(store.readPlan()!.briefs, total)}`);
        return;
      }
      if (!yes) {
        log(`Would plan ${total - have} more dishes with Claude (about $${Math.max(1, Math.ceil((total - have) / 100))}). Add --yes to go ahead.`);
        return;
      }
      const briefs = await planStep(store, claude(), { total, round: num(flags.round, DEFAULT_PLAN_ROUND), log });
      log(`\n${coverageReport(briefs, total)}\n\nSaved to plan.json. Edit it freely, then run \`sample\`.`);
      log(keepFiles(dir));
      return;
    }
    case 'cost': {
      log(spent());
      const left = dishesToSend(store).length;
      if (left) log(`${left} dishes left to write. As a batch with ${model ?? DEFAULT_MODEL}: ${estimateCost(left, { batch: true, model, perDish: spending(store, model ?? DEFAULT_MODEL).perDish })}.`);
      return;
    }
    case 'coverage': {
      const plan = store.readPlan();
      log(plan ? coverageReport(plan.briefs, plan.total) : 'No plan yet. Run `plan` first.');
      return;
    }
    case 'sample': {
      const slugs = list(flags.slugs);
      const briefs = dishesToSend(store, { retry: flags.retry === true, slugs, limit: slugs ? undefined : num(flags.count, 3) });
      if (!briefs.length) return log('Nothing to write: no plan, or every dish is done.');
      if (!yes) {
        log(`Would write ${briefs.length} dishes now (${estimateCost(briefs.length, { batch: false, model, perDish: spending(store, model ?? DEFAULT_MODEL).perDish })}):\n${briefs.map((b) => `  ${b.slug}`).join('\n')}\nAdd --yes to go ahead.`);
        return;
      }
      await sampleStep(store, claude(), briefs, log);
      log('\nRead them in review.md; problems are in report.md.');
      log(spent());
      const left = dishesToSend(store).length;
      if (left) log(`The other ${left} dishes as a batch: ${estimateCost(left, { batch: true, model, perDish: spending(store, model ?? DEFAULT_MODEL).perDish })}.`);
      return;
    }
    case 'submit': {
      const slugs = list(flags.slugs);
      const briefs = dishesToSend(store, { retry: flags.retry === true, slugs, limit: flags.limit ? num(flags.limit, 0) : undefined });
      if (!briefs.length) return log('Nothing to send: every planned dish is written or waiting in a batch.');
      const s = spending(store, model ?? DEFAULT_MODEL);
      if (typeof flags.budget === 'string') {
        // A batch can't be stopped halfway, so check before sending, with headroom.
        const budget = num(flags.budget, 0);
        const est = estimateUsd(briefs.length, { batch: true, model, perDish: s.perDish });
        if (!s.perDish) return log('Run a sample with this model first, so the budget check uses real token counts.');
        if (est === undefined) return log(`No known price for ${model}, so the budget can't be checked.`);
        const check = budgetCheck(s.usd, est, briefs.length, budget);
        if (!check.ok) {
          return log(
            `Over budget: $${s.usd.toFixed(2)} spent + about $${est.toFixed(2)} for ${briefs.length} dishes (allowing ${Math.round((BUDGET_MARGIN - 1) * 100)}% extra) is more than $${budget}. ` +
              `About ${check.fits} dishes fit: add --limit ${check.fits}.`,
          );
        }
        log(`Budget check: $${s.usd.toFixed(2)} spent + about $${est.toFixed(2)} for this batch, within $${budget}.`);
      }
      if (!yes) {
        log(`Would send ${briefs.length} dishes as a batch (${estimateCost(briefs.length, { batch: true, model, perDish: s.perDish })}). Add --yes to go ahead.`);
        return;
      }
      const id = await submitStep(store, claude(), briefs);
      log(`Sent batch ${id} with ${briefs.length} dishes. Most batches finish within an hour. Run \`collect\` (or \`collect --wait\`).`);
      log(keepFiles(dir));
      return;
    }
    case 'collect': {
      for (;;) {
        const { waiting } = await collectStep(store, claude(), log);
        if (!waiting || flags.wait !== true) break;
        log('Checking again in 2 minutes…');
        await sleep(120_000);
      }
      log(spent());
      const s = buildStep(store);
      log(`\nKept ${s.kept} recipes (+${s.quick} quick, +${s.highProtein} high-protein). Rejected ${s.rejected}, failed ${s.failed}, not generated ${s.notGenerated}${s.edited ? `, ${s.edited} hand-corrected` : ''}. See report.md.`);
      return;
    }
    case 'build': {
      const s = buildStep(store);
      log(`Kept ${s.kept} recipes (+${s.quick} quick, +${s.highProtein} high-protein). Rejected ${s.rejected}, failed ${s.failed}, not generated ${s.notGenerated}${s.edited ? `, ${s.edited} hand-corrected` : ''}. See report.md.`);
      return;
    }
    case 'load': {
      const r = await loadStep(store, supabaseBankTable(), { updatePublished: flags['update-published'] === true, slugs: list(flags.slugs) });
      log(
        `Added ${r.inserted} drafts, updated ${r.updated}, left ${r.skipped} published rows alone` +
          `${r.replaced ? `, replaced ${r.replaced} AI-request drafts` : ''}. Run \`publish\` when you're happy with them.`,
      );
      return;
    }
    case 'import-ai': {
      const r = await importAiStep(store, supabaseBankTable(), { limit: flags.limit ? num(flags.limit, 0) : undefined });
      log(
        `Added ${r.added.length} dishes people asked the AI for to plan.json` +
          `${r.repeats ? ` (skipped ${r.repeats} already in the bank, planned or built in)` : ''}${r.broken ? `, ${r.broken} unusable` : ''}.` +
          (r.added.length ? ` Run \`submit\` to write them as full bank recipes.` : ''),
      );
      return;
    }
    case 'publish': {
      const n = await publishStep(supabaseBankTable(), list(flags.ids));
      log(`Published ${n} recipes. Phones pick them up on their next check (within 6 hours).`);
      return;
    }
    case 'weekly': {
      // Its own folder: a new run clears it, so never the main plan's.
      const wdir = typeof flags.dir === 'string' ? flags.dir : 'recipe-bank-weekly';
      if (wdir === 'recipe-bank') return log('`weekly` needs a folder of its own: leave out --dir, or name another folder.');
      const wstore = fileStore(wdir);
      const table = supabaseBankTable();
      const m = model ?? DEFAULT_MODEL;
      const budget = num(flags.budget, 10);
      const limit = flags.limit ? num(flags.limit, 0) : undefined;
      const estimate = (n: number) => estimateUsd(n, { batch: true, model: m, perDish: spending(wstore, m).perDish });
      if (!yes) {
        // Reads only: what a new run would do now.
        const state = wstore.readWeekly();
        if (state && !state.finishedAt) log(`A run started ${state.startedAt} isn't finished: --yes carries it on.`);
        const r = await importAiStep(memoryStore(), table, { limit });
        const usd = estimate(r.added.length);
        log(
          `AI requests waiting: ${r.added.length} new dishes to write` +
            `${r.inBank.length ? `, ${r.inBank.length} the bank already has (their drafts would be deleted)` : ''}` +
            `${r.broken ? `, ${r.broken} too broken to use` : ''}.` +
            (r.added.length ? ` Writing them as a batch with ${m}: about $${usd?.toFixed(2) ?? '?'} (budget $${budget}).` : '') +
            ' Add --yes to go ahead.',
        );
        return;
      }
      const r = await weeklyStep(wstore, table, claude(), {
        limit,
        budget,
        estimate,
        waitMs: num(flags['wait-minutes'], 100) * 60_000,
        pollMs: 120_000,
        sleep,
        log,
      });
      log(`\n${weeklySummary(r, wdir)}`);
      return;
    }
    case 'retag': {
      if (flags.desserts === true) {
        // Writes to published rows unless --dry-run: run it only with the owner's go-ahead.
        const list = sweetRetags(await readPublished());
        const dryRun = flags['dry-run'] === true;
        log(formatSweetRetags(list, dryRun));
        if (dryRun || !list.length) return;
        const n = await applySweetRetags(supabaseBankTable(), list);
        log(`Retagged ${n} published recipes. Phones pick them up on their next check (within 6 hours).`);
        return;
      }
      // Read-only on purpose: changing published rows needs the owner's go-ahead.
      if (flags['dry-run'] !== true) {
        log('retag only has a dry run for now: add --dry-run. It reads the published bank and changes nothing.');
        return;
      }
      const rep = retagReport(await readPublished());
      if (typeof flags.json === 'string') writeFileSync(flags.json, JSON.stringify(rep, null, 2));
      log(formatReport(rep));
      return;
    }
    case 'baby':
      return babyCommand(flags, { dir, model, yes, log });
    default:
      log(
        'Commands: plan, coverage, cost, import-ai, sample, submit, collect, build, load, publish, weekly, retag, baby. See scripts/recipe-bank/README.md.',
      );
  }
}

/** What a weekly run did, for whoever reads the log. */
function weeklySummary(r: WeeklyResult, dir: string): string {
  if (r.waiting) {
    return `A batch is still running. Run the same command again later to finish: it carries on where it stopped (${dir}/weekly.json). Spent so far: about $${r.usd.toFixed(2)}.`;
  }
  const label = { quick: '20-minute', 'high-protein': 'high-protein' } as const;
  const lines = [
    r.published.length
      ? `Published ${r.published.length} new dishes (phones get them within 6 hours):`
      : 'Nothing new to publish this week.',
    ...r.published.map((p) => `  - ${p.title}${p.versions.length ? ` (+ ${p.versions.map((v) => label[v]).join(' and ')} version)` : ''}`),
  ];
  if (r.repeats) lines.push(`Deleted ${r.repeats} AI-request drafts for dishes the bank already has.`);
  if (r.dropped.length) {
    lines.push(`Didn't pass the checks after a retry, so their drafts were deleted (${r.dropped.length}):`);
    lines.push(...r.dropped.map((d) => `  - ${d.title}: ${d.why}`));
  }
  if (r.later) lines.push(`Left ${r.later} for next week: over this run's budget. Their drafts stay.`);
  lines.push(`Spent about $${r.usd.toFixed(2)}. Details: ${dir}/report.md and ${dir}/review.md.`);
  if (r.published.length) lines.push(`The published ids are in ${dir}/published.txt, for \`baby --dir ${dir} --submit --ids "$(cat ${dir}/published.txt)"\`.`);
  return lines.join('\n');
}

/** The one-time Baby-friendly review of the published bank (baby.ts). */
async function babyCommand(
  flags: Record<string, string | true>,
  ctx: { dir: string; model?: string; yes: boolean; log: (m: string) => void },
): Promise<void> {
  const { dir, yes, log } = ctx;
  const modes = ['sample', 'submit', 'collect', 'load'].filter((m) => flags[m] !== undefined);
  if (modes.length > 1) return log('Use one of --sample, --submit, --collect or --load at a time.');
  const store = babyFileStore(dir);
  const model = ctx.model ?? DEFAULT_MODEL;
  const effort = (typeof flags.effort === 'string' ? flags.effort : 'medium') as Effort;
  const client = () => anthropicBabyClient({ model, effort });
  const perReview = () => babySpending(store, model).perReview;
  const cost = (n: number, batch: boolean) => {
    const usd = babyEstimateUsd(n, { batch, model, perReview: perReview() });
    return usd === undefined ? `cost unknown for ${model}` : `about $${usd.toFixed(2)}, ${perReview() ? 'from your samples' : 'a high guess until you run a sample'}`;
  };
  const spent = () => {
    const s = babySpending(store);
    if (!s.calls) return 'Nothing spent on baby reviews yet.';
    const per = s.perReview ? ` Average per review: ${s.perReview.input.toLocaleString()} input + ${s.perReview.output.toLocaleString()} output tokens.` : '';
    const unpriced = s.unpriced ? ` (${s.unpriced} calls on a model without a known price left out)` : '';
    return `Spent so far on baby reviews: about $${s.usd.toFixed(2)}${unpriced}, ${s.calls} calls.${per}`;
  };
  const writeReview = () => store.writeReview(babyReviewText(store));

  if (flags.collect !== undefined) {
    for (;;) {
      const { waiting } = await babyCollectStep(store, client(), log);
      if (!waiting || flags.wait !== true) break;
      log('Checking again in 2 minutes…');
      await sleep(120_000);
    }
    writeReview();
    log(`${spent()}\nRead ${dir}/baby-review.md, then write the reviews into the bank with \`baby --load\`.`);
    return;
  }

  // Everything else starts from what's published now. Reading changes nothing.
  const rows = (await readPublished()) as LiveRow[];

  if (flags.load !== undefined) {
    const plan = babyLoadPlan(rows, store);
    const no = plan.write.filter((w) => w.recipe.baby?.ok === false).length;
    const changed = plan.changed.length
      ? ` ${plan.changed.length} recipes changed since their review and are left out: \`baby --submit\` reviews them again.`
      : '';
    if (!plan.write.length) return log(`Nothing to write: ${plan.same} reviews are already in the bank.${changed}`);
    if (!yes) {
      log(
        `Would write ${plan.write.length} reviews into published recipes (${no} take the Baby-friendly label off). ` +
          `${plan.same} are already there.${changed} Phones get them on their next check. Add --yes to go ahead.`,
      );
      return;
    }
    const r = await babyLoadStep(plan, supabaseBabyTable(), log);
    log(
      `Wrote ${r.written} reviews (${no} take the label off).` +
        `${r.skipped.length ? ` ${r.skipped.length} recipes changed while loading and were left alone: run \`baby --load\` again.` : ''}` +
        `${changed} Phones get them on their next check (within 6 hours).`,
    );
    return;
  }

  const ids = list(flags.ids);
  // An empty --ids (say, from an empty file) means none, never "everything".
  if (flags.ids !== undefined && !ids?.length) return log('No recipe ids given (--ids is empty): nothing to review.');
  const queue = babyQueue(rows, store, { retry: flags.retry === true, ids });

  if (flags.sample !== undefined) {
    const items = ids ? queue : spread(queue, num(flags.sample, 5));
    if (!items.length) return log('Nothing to review: every published recipe the rules pass is reviewed or waiting in a batch.');
    if (!yes) {
      log(`Would review ${items.length} recipes now (${cost(items.length, false)}):\n${items.map((i) => `  ${i.id}`).join('\n')}\nAdd --yes to go ahead.`);
      return;
    }
    await babySampleStep(store, client(), items, log);
    writeReview();
    log(`\nRead them in ${dir}/baby-review.md.\n${spent()}`);
    const left = babyQueue(rows, store).length;
    if (left) log(`The other ${left} as a batch: ${cost(left, true)}.`);
    return;
  }

  if (flags.submit !== undefined) {
    const items = flags.limit ? queue.slice(0, num(flags.limit, 0)) : queue;
    if (!items.length) return log('Nothing to send: every published recipe the rules pass is reviewed or waiting in a batch.');
    if (typeof flags.budget === 'string') {
      // A batch can't be stopped halfway, so check before sending, with headroom.
      const budget = num(flags.budget, 0);
      const s = babySpending(store, model);
      if (!s.perReview) return log('Run a sample with this model first (`baby --sample 10 --yes`), so the budget check uses real token counts.');
      const est = babyEstimateUsd(items.length, { batch: true, model, perReview: s.perReview });
      if (est === undefined) return log(`No known price for ${model}, so the budget can't be checked.`);
      const check = budgetCheck(s.usd, est, items.length, budget);
      if (!check.ok) {
        return log(
          `Over budget: $${s.usd.toFixed(2)} spent + about $${est.toFixed(2)} for ${items.length} reviews (allowing ${Math.round((BUDGET_MARGIN - 1) * 100)}% extra) is more than $${budget}. ` +
            `About ${check.fits} reviews fit: add --limit ${check.fits}.`,
        );
      }
      log(`Budget check: $${s.usd.toFixed(2)} spent + about $${est.toFixed(2)} for this batch, within $${budget}.`);
    }
    if (!yes) {
      log(`Would send ${items.length} recipes for review as a batch (${cost(items.length, true)}). Add --yes to go ahead.`);
      return;
    }
    const id = await babySubmitStep(store, client(), items);
    log(`Sent batch ${id} with ${items.length} recipes. Most batches finish within an hour. Run \`baby --collect\` (or \`baby --collect --wait\`).`);
    log(
      `Commit ${dir}/baby-batches.json now${dir === 'recipe-bank' ? '' : ' (git add -f: other folders are git-ignored)'}: ` +
        'with it, a wiped machine can download the results again with `baby --collect`.',
    );
    return;
  }

  // No step named: say what there is to do.
  const passing = rows.filter((r) => babyCheck(r.recipe).rulesOk).length;
  const inBank = rows.filter((r) => r.recipe.baby).length;
  const toLoad = babyLoadPlan(rows, store).write.length;
  const pending = store.readBatches().filter((b) => !b.collected).reduce((n, b) => n + b.items.length, 0);
  log(
    [
      `Published recipes: ${rows.length}. The rules pass ${passing}: a review can take the label off those or add tips, nothing else.`,
      `Reviews: ${inBank} in the bank, ${toLoad} here waiting for \`baby --load\`, ${pending} waiting in a batch.`,
      queue.length
        ? `To review: ${queue.length}. As a batch with ${model} at ${effort} effort: ${cost(queue.length, true)}.`
        : 'Nothing left to review.',
      queue.length && !perReview() ? 'Start with a sample, to read some reviews and measure the cost: `npm run bank -- baby --sample 10 --yes`.' : '',
      spent(),
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
