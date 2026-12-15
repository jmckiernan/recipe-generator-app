# Recipe bank generator

Fills the Supabase `recipe_bank` table (`supabase/migrations/0007_recipe_bank.sql`) with
ready-made recipes. For each dish, Claude writes the recipe plus a **20-minute version**
and a **high-protein version**. The app downloads them and serves them without an AI call.

Work happens in `recipe-bank/`. Supabase holds the real bank. The raw results there are
git-ignored, but commit `plan.json` and `batches.json` after `plan` and `submit`: with them,
a fresh machine can pick up where you left off (see [If the machine is wiped](#if-the-machine-is-wiped)).

## Before you start

- Claude: `ant auth login`, or set `ANTHROPIC_API_KEY`.
- Supabase (only for `import-ai`, `load` and `publish`): set `SUPABASE_URL` and
  `SUPABASE_SECRET_KEY` (`SUPABASE_SERVICE_ROLE_KEY` works too). For the key, use either a secret key (`sb_secret_…`, under
  Project Settings → API Keys) or the legacy `service_role` key (same page, legacy tab).
  It can write anything in the database: keep it on your machine or server, never in the app.
  In a cloud session where the key is saved as a network secret for your Supabase host,
  set `SUPABASE_SECRET_KEY` to any placeholder: the key is added on the way out.
- Run `0007_recipe_bank.sql` in the Supabase SQL Editor if you haven't yet.
- In a Claude Code cloud session:
  - Put `NODE_USE_ENV_PROXY=1` in front of every command. Node's built-in `fetch` ignores
    the session's proxy otherwise, and every call fails with "fetch failed".
  - Claude API keys can't be saved as network secrets. Save yours as an environment
    variable in the environment's settings, under a name of your own (a variable named
    `ANTHROPIC_API_KEY` didn't reach the shell), and pass it on per command:

    ```bash
    ANTHROPIC_API_KEY="$RECIPE_BANK_ANTHROPIC_KEY" NODE_USE_ENV_PROXY=1 npm run bank -- sample --yes
    ```

  - Load as soon as results are in: a restarted session starts with an empty disk.

Commands that cost money only print what they would do until you add `--yes`.

## Steps

```bash
npm run bank -- plan --yes            # plan 300 dishes (about $1); re-run to continue
npm run bank -- coverage              # check the balance of meals, proteins and times
```

Open `recipe-bank/plan.json` and edit it if you like: remove dishes, change titles or
ideas. Then try a few before paying for the rest:

```bash
npm run bank -- sample --count 5 --yes
npm run bank -- cost                  # what that really cost, and the estimate for the rest
```

Read `recipe-bank/review.md` (the recipes, written out) and `recipe-bank/report.md`
(anything rejected and why). When they look right:

```bash
npm run bank -- submit --yes          # the rest, as one batch at half price
npm run bank -- collect --wait        # usually done within an hour
npm run bank -- submit --retry --yes  # optional: retry rejected or failed dishes
npm run bank -- collect --wait
npm run bank -- load                  # into Supabase as drafts (phones can't see them)
npm run bank -- publish               # phones download them on their next check
```

`load` is safe to run again: new rows are added, drafts are updated, published rows are
left alone (add `--update-published` to send edits to phones).

`retag --dry-run` reads every published row and lists the ones still tagged `quick`
though a step needs a long wait the minutes leave out ("freeze 24 hours", "refrigerate
overnight"), plus any `quick` version that should be unpublished. It changes nothing.
The rule lives in `src/domain/waitTime.ts`, shared with the app.

## Choosing a model (compare before the full run)

Plan once, then write the same few dishes with each model into separate folders and
compare `review.md`, `report.md` and `cost` side by side:

```bash
npm run bank -- plan --total 600 --yes                       # Claude Opus 5.5 plans (about $5)
mkdir -p recipe-bank-opus && cp recipe-bank/plan.json recipe-bank-opus/
npm run bank -- sample --slugs a,b,c,d,e,f --model claude-sonnet-5-5 --effort medium --yes
npm run bank -- sample --slugs a,b,c,d,e,f --dir recipe-bank-opus --yes
npm run bank -- cost --model claude-sonnet-5-5
npm run bank -- cost --dir recipe-bank-opus
```

Then send the full run with the model you picked and a spending cap. `--budget` refuses
to send a batch that could go over (spent so far, plus the estimate from your samples
with 20% extra), and says how many dishes would fit:

```bash
npm run bank -- submit --model claude-sonnet-5-5 --effort medium --budget 25 --yes
```

## Dishes people asked the AI for

When the AI server has `SUPABASE_SECRET_KEY` set, every recipe it writes for
someone is saved to the bank as a draft with origin `ai-request` (`server/bank.ts`). Only
the recipe is kept: never the person's request, their food, or the "why this fits you"
line. One draft per dish title; repeats are ignored. Drafts never reach phones.

Every so often, turn them into proper bank recipes:

```bash
npm run bank -- import-ai             # free: adds them to plan.json, skipping repeats
npm run bank -- submit --yes          # written in full, with versions and nutrition
npm run bank -- collect --wait
npm run bank -- load                  # also deletes the rough drafts they replace
npm run bank -- publish
```

`import-ai` adds on top of the plan and doesn't follow the coverage targets: these are
dishes people actually wanted. Add `--limit N` to take only the oldest N.

## Simple meals

The dishes for the app's Simple meals screen (2, 3 or 4 ingredients) have their own
folder, `recipe-bank-simple/`, so give every command `--dir recipe-bank-simple`. Their plan
is written by hand, not with `plan`. Each dish in `recipe-bank-simple/plan.json` has a
`simple` part next to the usual fields:

```json
"simple": {
  "ingredients": ["egg", "garlic and herb cheese spread"],
  "brands": { "garlic and herb cheese spread": "Boursin" },
  "optional": "chive"
}
```

- `ingredients`: exactly the ones that count, named as on a shopping list. Salt, black
  pepper, plain cooking oil and water are free and never listed. The app counts the same
  way (`src/domain/simpleMeals.ts`).
- `brands` (optional): a brand to suggest. The recipe names the kind of product and keeps
  the brand as a tip on that ingredient.
- `optional` (optional): the one garnish the recipe may add.

Simple dishes have their own writing rules (`SIMPLE_RECIPE_SYSTEM` in `prompts.ts`). There's
no 20-minute version, since they're quick already. A high-protein version must keep the
count: more of something, or one ingredient swapped. Waits of an hour or more ("chill
overnight", "freeze 4 hours") stay out of `minutes`, and the app shows them as "10 min +
chill overnight". `validate.ts` rejects a dish that adds, drops or miscounts an ingredient,
or adds an optional one the plan didn't offer. The planned title is kept.

```bash
npm run bank -- coverage --dir recipe-bank-simple     # ingredient counts, meals, brand tips
npm run bank -- sample --dir recipe-bank-simple --slugs palmiers,boursin-soft-scrambled-eggs --yes
npm run bank -- submit --dir recipe-bank-simple --yes
npm run bank -- collect --dir recipe-bank-simple --wait
npm run bank -- load --dir recipe-bank-simple         # as drafts
npm run bank -- publish --dir recipe-bank-simple
```

`publish` without `--ids` publishes every generated draft in the table, whichever folder it
came from (never `ai-request` drafts). Publish one folder's drafts at a time, or pass
`--ids`. The first 350 dishes and 56 high-protein versions cost about $11 as batches with
Claude Opus 5.5.

## Cost

Each dish is three full recipes (main, 20-minute, high-protein) with nutrition, so 300
dishes is 900 recipes. Before any sample has run, the estimate assumes a generous 1,500
input and 8,000 output tokens per dish (the output includes the model's thinking): **about
$25 for 300 dishes** as a batch at Claude Opus 5.5 prices ($4 / $20 per million tokens,
halved for batches), so under 3 cents a recipe. Planning is about $1 and a 5-dish sample
under $1.

After a sample, every estimate uses the tokens your samples really used, and
`npm run bank -- cost` shows what's been spent and what the rest should cost. Ways to
spend less: `--effort medium` (less thinking), or `--model claude-sonnet-5-5` (half the
price per token). Try either on a sample and compare `review.md` before the full run.
Options: `--model <id>`, `--effort low|medium|high` (default `high`), `--dir <folder>`.

## If the machine is wiped

`plan.json` and `batches.json` are enough to carry on. Check them out on the new machine
and run `npm run bank -- collect`: a batch whose results aren't on this machine is
downloaded again (Anthropic keeps batch results for 29 days), then `build` and `load` work
as usual. Recipes written with `sample` aren't in a batch: if they weren't loaded yet,
write them again with `sample --slugs …`.

Planning asks for 20 dishes at a time (`--round`). If a reply comes back cut off, the
next round asks for half as many; what's planned so far is saved after every round.

## What gets checked

Every recipe is checked before it can reach the bank (`validate.ts`):

- times are realistic, and hands-on time is no more than total time
- calories match the protein, carbs and fat (within 20%)
- every non-optional, non-staple ingredient is used in the steps
- no duplicate ingredients, and no amounts inside ingredient names
- the main protein is one of the ingredients (a close name counts: "chicken thigh" for
  "boneless skinless chicken thigh"; the ingredient's own name is stored)
- the quick version takes 20 minutes or less, and less time than the recipe
- the high-protein version has at least 25% (and 8 g) more protein per serving, with
  the same servings
- tags like vegetarian, vegan, seafood, high-protein (30 g+) and quick are worked out
  from the recipe itself, not trusted from the model

A failing main recipe is rejected; a failing version is dropped and the recipe kept.
The database checks the shape again when rows are loaded.

## Coverage

`coverage.ts` sets the balance as shares of the total, so the same plan shape works for
300 or 3,000 dishes. Dinners 55%, lunches 25%, breakfasts 15%, sides 5%; chicken 20%,
seafood 13%, legumes 12%, vegetable dishes 12%, beef 10%, and so on; 20% take 15 minutes
or less and half take 16 to 30. Change `SHARES` to rebalance.
