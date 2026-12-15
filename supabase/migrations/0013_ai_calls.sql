-- FridgeChef: what each AI request really cost.
-- Run once in the Supabase SQL Editor (safe to run again). Needs nothing else.
--
-- One row per AI request (recipe ideas, a receipt or food photo, a typed or
-- spoken list, a video caption, finding recipes on your sites). The server
-- works out the cost from the token counts Claude sends back with each answer,
-- at list prices (server/aiCost.ts), and adds web searches at 1¢ each.
--
-- Who writes what: only the server, with the project's secret key
-- (netlify/functions/api.mts). Nobody can read or write it through the app's
-- anon key. Admin → Stats shows the totals.
--
-- Before this runs, the server logs one warning and carries on; AI still works.
--
-- Handy queries:
--   Cost per person over the last 30 days (who costs the most):
--     select user_id, count(*) as requests, round(sum(cost_usd), 4) as usd
--       from public.ai_calls where created_at > now() - interval '30 days'
--      group by 1 order by 3 desc limit 20;
--   Average cost of each feature, by model:
--     select route, models, count(*) as requests, round(avg(cost_usd), 5) as avg_usd,
--            round(avg(input_tokens)) as avg_in, round(avg(output_tokens)) as avg_out,
--            sum(web_searches) as searches
--       from public.ai_calls where created_at > now() - interval '30 days'
--      group by 1, 2 order by 1, 2;
--   Per household (shared fridge), for a family plan:
--     select m.household_id, count(*) as requests, round(sum(c.cost_usd), 4) as usd
--       from public.ai_calls c join public.household_members m using (user_id)
--      where c.created_at > now() - interval '30 days'
--      group by 1 order by 3 desc limit 20;

create table if not exists public.ai_calls (
  id                 bigint generated always as identity primary key,
  created_at         timestamptz not null default now(),
  -- Kept when the account is deleted, so the totals stay right.
  user_id            uuid references auth.users (id) on delete set null,
  route              text not null check (char_length(route) <= 40),
  -- The model(s) that answered, e.g. 'claude-haiku-5-5' (comma-separated if a fallback ran).
  models             text not null default '' check (char_length(models) <= 200),
  -- What the app got back: 200 on success.
  status             integer not null,
  -- Claude calls behind this request (finding recipes can take several), and how many threw.
  calls              integer not null default 0 check (calls >= 0),
  failed_calls       integer not null default 0 check (failed_calls >= 0),
  input_tokens       integer not null default 0 check (input_tokens >= 0),
  output_tokens      integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens  integer not null default 0 check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0 check (cache_write_tokens >= 0),
  web_searches       integer not null default 0 check (web_searches >= 0),
  cost_usd           numeric(12, 6) not null default 0 check (cost_usd >= 0),
  duration_ms        integer not null default 0 check (duration_ms >= 0)
);

create index if not exists ai_calls_created on public.ai_calls (created_at);
create index if not exists ai_calls_user_created on public.ai_calls (user_id, created_at);

alter table public.ai_calls enable row level security;
-- No policies: people can't see or change these rows. Only the server's key can.
revoke all on public.ai_calls from anon, authenticated;
grant select, insert, delete on public.ai_calls to service_role;
