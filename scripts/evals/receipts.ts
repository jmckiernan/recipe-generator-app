// The receipt accuracy set: real receipts (paper, emailed, texted, delivery apps), each with
// what a person reads off it, run through the same reader the app uses (server/core.ts).
// Restaurant receipts are only routed to Eating out automatically while this set passes:
// no receipt confidently sent to the wrong place, the right kind 95%+ of the time, the
// right total 90%+.
//
//   ANTHROPIC_API_KEY=... npx tsx scripts/evals/receipts.ts
//
// The photos stay out of git (they show addresses and names): put them in
// scripts/evals/receipts/images/ under the names cases.json gives. Ask in the project
// for the shared folder of them.

import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { handleApi } from '../../server/core';
import { score, summarize, type Answer, type Expected } from './score';

const DIR = join(__dirname, 'receipts');
const cases = JSON.parse(readFileSync(join(DIR, 'cases.json'), 'utf8')) as Expected[];
const media = (f: string) => (extname(f).toLowerCase() === '.png' ? 'image/png' : extname(f).toLowerCase() === '.webp' ? 'image/webp' : 'image/jpeg');

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('Set ANTHROPIC_API_KEY to run the receipt set.');
  const scores = [];
  for (const c of cases) {
    const paths = c.files.map((f) => join(DIR, 'images', f));
    const missing = paths.filter((p) => !existsSync(p));
    if (missing.length) {
      console.log(`skip  ${c.files.join(', ')} (no image)`);
      continue;
    }
    const images = paths.map((p) => ({ imageBase64: readFileSync(p).toString('base64'), mediaType: media(p) }));
    const body = images.length === 1 ? images[0] : { kind: 'receipt', images };
    const out = await handleApi('receipt', body);
    const got = (out.status === 200 ? out.body : {}) as Answer;
    const s = score(c, got);
    scores.push(s);
    const mark = s.confidentlyWrong ? 'WRONG' : s.asked ? 'asked' : s.kindOk ? 'ok   ' : 'miss ';
    const extra = c.kind === 'restaurant' ? ` place:${s.placeOk ? 'ok' : got.store} total:${s.totalOk ? 'ok' : got.total}` : '';
    console.log(`${mark} ${c.files[0]} → ${got.kind}${got.sure === false ? '?' : ''}${extra}`);
  }
  const sum = summarize(scores);
  console.log(
    `\n${sum.cases} receipts: right kind ${sum.kind}%, confidently wrong ${sum.confidentlyWrong}, asked ${sum.asked}` +
      `${sum.place !== undefined ? `, place ${sum.place}%` : ''}${sum.total !== undefined ? `, total ${sum.total}%` : ''}`,
  );
  console.log(sum.pass ? 'PASS' : 'FAIL');
  process.exitCode = sum.pass ? 0 : 1;
}

void main();
