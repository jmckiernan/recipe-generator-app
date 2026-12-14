// Times suggest() and planWeek() over the real recipe bank.
//
//   npx tsx scripts/bench/matcher.ts [bank.json]
//
// bank.json: published recipe_bank rows (select=*&status=eq.published), kept out of git.
// Default path: recipe-bank/published.json (ignored by .gitignore). Fetch it with
//   curl -H 'apikey: <anon key>' '<SUPABASE_URL>/rest/v1/recipe_bank?select=*&status=eq.published&order=id&offset=0&limit=1000'
// (and offset=1000, 2000 ...), then join the pages into one array.

import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { parseBankRecipe, type BankRow } from '../../src/sync/bank';
import { versionsByMain } from '../../src/domain/bankVersions';
import { withVersions } from '../../src/domain/bankVersions';
import { suggest } from '../../src/domain/matcher';
import { planWeek } from '../../src/domain/weekPlan';
import type { Recipe } from '../../src/domain/types';
import { fridge, profile, ratings, START } from '../../__tests__/support/perfScenario';

const path = process.argv[2] ?? 'recipe-bank/published.json';
const rows = JSON.parse(readFileSync(path, 'utf8')) as BankRow[];
const all = rows.map(parseBankRecipe).filter((r): r is Recipe => !!r);
const mains = all.filter((r) => !r.variantOf);
const versions = versionsByMain(all.filter((r) => r.variantOf));
console.log(`${rows.length} rows, ${mains.length} main dishes, ${versions.size} with versions`);

function time<T>(label: string, runs: number, fn: () => T): T {
  let out!: T;
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    out = fn();
    ms.push(performance.now() - t0);
  }
  const sorted = [...ms].sort((a, b) => a - b);
  console.log(
    `${label.padEnd(36)} first ${ms[0].toFixed(1).padStart(8)} ms   median ${sorted[Math.floor(runs / 2)].toFixed(1).padStart(8)} ms   (${runs} runs)`,
  );
  return out;
}

const inv = fridge();
const runs = Number(process.env.RUNS ?? 5);
const tonight = () => {
  const s = time('suggest (Tonight, canBuy 1)', runs, () => suggest(withVersions(mains, versions, {}), inv, profile, ratings, { canBuy: 1 }, START));
  console.log(`  -> ${s.length} suggestions, top: ${s.slice(0, 3).map((x) => x.recipe.id).join(', ')}`);
  time('suggest (30 min, canBuy 2)', runs, () =>
    suggest(withVersions(mains, versions, { maxMinutes: 30 }), inv, profile, ratings, { canBuy: 2, maxMinutes: 30 }, START),
  );
};
const week = () => {
  const plan = time('planWeek (7 nights, canBuy 1)', runs, () => planWeek(mains, inv, profile, ratings, { days: 7, canBuy: 1, versions }, START));
  console.log(`  -> ${plan.days.map((d) => d.recipeId ?? '-').join(', ')}`);
  time('planWeek (7, 30 min, high-protein)', runs, () =>
    planWeek(mains, inv, profile, ratings, { days: 7, canBuy: 1, maxMinutes: 30, types: ['high-protein'], versions }, START),
  );
};
// PLAN_FIRST=1: the week plan with nothing cached yet (opening the Week plan tab first).
if (process.env.PLAN_FIRST) {
  week();
  tonight();
} else {
  tonight();
  week();
}
