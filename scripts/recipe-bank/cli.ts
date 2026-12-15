// Recipe bank generator. Run with:  npm run bank -- <command> [options]
//
//   plan      [--total 300] [--round 20] --yes   plan the dishes (Claude, about $1 per 100)
//   coverage                                     how the plan covers meals, proteins, times
//   cost                                         what's been spent, and the estimate for the rest
//   import-ai [--limit N]                        add dishes people asked the app's AI for (free)
//   sample    [--count 3 | --slugs a,b] [--retry] --yes
//                                                write a few dishes now, to check quality
//   submit    [--limit N] [--slugs a,b] [--retry] [--budget 25] --yes
//                                                send the rest as a batch (half price);
//                                                --slugs only those (if not yet written);
//                                                --budget refuses if it could go over
//   collect   [--wait]                           fetch finished batches, rebuild the outputs
//   build                                        rebuild bank.jsonl / report.md / review.md
//   load      [--update-published] [--slugs a,b] put bank.jsonl in Supabase as drafts
//                                                (--slugs: only those dishes and their versions)
//   publish   [--ids a,b]                        publish drafts so phones download them
//   retag     --dry-run [--json out.json]        list published rows that are wrongly 'quick' (reads only)
//   retag     --desserts [--dry-run]             tag published sweets 'dessert' (and 'baking'), not 'side'
//
// Shared options: --dir recipe-bank  --model claude-opus-5-5  --effort high
// Paid commands only print what they would do unless you add --yes.
//
// Credentials: Claude via `ant auth login` or ANTHROPIC_API_KEY. Supabase via
// SUPABASE_URL and SUPABASE_SECRET_KEY (import-ai, load and publish only).

import { anthropicClient, BUDGET_MARGIN, DEFAULT_MODEL, estimateCost, estimateUsd, type Effort } from './claude';
import { coverageReport, buildStep, DEFAULT_PLAN_ROUND, collectStep, dishesToSend, importAiStep, loadStep, planStep, publishStep, sampleStep, spending, submitList, submitStep } from './run';
import { fileStore } from './store';
import { supabaseBankTable } from './supabase';
import { applySweetRetags, formatReport, formatSweetRetags, readPublished, retagReport, sweetRetags } from './retag';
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
      // --slugs narrows the batch to dishes added since the rest were written somewhere else
      // (a fresh machine doesn't know those are done, and would send the whole plan).
      const only = list(flags.slugs);
      const briefs = submitList(dishesToSend(store, { retry: flags.retry === true }), only, flags.limit ? num(flags.limit, 0) : undefined);
      if (!briefs.length) return log('Nothing to send: every planned dish is written or waiting in a batch.');
      const s = spending(store, model ?? DEFAULT_MODEL);
      if (typeof flags.budget === 'string') {
        // A batch can't be stopped halfway, so check before sending, with headroom.
        const budget = num(flags.budget, 0);
        const est = estimateUsd(briefs.length, { batch: true, model, perDish: s.perDish });
        if (!s.perDish) return log('Run a sample with this model first, so the budget check uses real token counts.');
        if (est === undefined) return log(`No known price for ${model}, so the budget can't be checked.`);
        const worst = s.usd + est * BUDGET_MARGIN;
        if (worst > budget) {
          const fits = Math.floor((budget - s.usd) / ((est * BUDGET_MARGIN) / briefs.length));
          return log(
            `Over budget: $${s.usd.toFixed(2)} spent + about $${est.toFixed(2)} for ${briefs.length} dishes (allowing ${Math.round((BUDGET_MARGIN - 1) * 100)}% extra) is more than $${budget}. ` +
              `About ${Math.max(0, fits)} dishes fit: add --limit ${Math.max(0, fits)}.`,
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
          `${r.repeats ? ` (skipped ${r.repeats} already planned or built in)` : ''}${r.broken ? `, ${r.broken} unusable` : ''}.` +
          (r.added.length ? ` Run \`submit\` to write them as full bank recipes.` : ''),
      );
      return;
    }
    case 'publish': {
      const n = await publishStep(supabaseBankTable(), list(flags.ids));
      log(`Published ${n} recipes. Phones pick them up on their next check (within 6 hours).`);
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
    default:
      log(
        'Commands: plan, coverage, cost, import-ai, sample, submit, collect, build, load, publish, retag. See scripts/recipe-bank/README.md.',
      );
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
