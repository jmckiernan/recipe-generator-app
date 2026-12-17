-- FridgeChef: "What people look for", for the owner dashboard (Admin → Stats).
-- Run after 0001–0024 in the Supabase SQL Editor (safe to run again).
--
-- What's counted (the app sends it with count_interest(); sync/searchInterest.ts):
--
--   search       the words of a recipe search that found nothing
--   restaurant   a restaurant someone asked for copycat ideas of
--   import_site  the site of a recipe link someone pasted ("allrecipes.com"), never the link
--   video_site   the site of a video link someone pasted ("youtube.com"), never the link
--
-- What the owner was promised:
--
-- * A term is never linked to a person. No account id, email or device id is stored with
--   it. To count different people without knowing who they are, each row keeps a keyed
--   hash of (account, kind, term): sha256(secret || 'term:' || account || ':' || kind ||
--   ':' || term). The secret is 32 random bytes made when this migration first runs, kept
--   in private.interest_secret, which nobody but the database owner can read: not people
--   signed in, not the anonymous key, and not the server's secret key (service_role), so
--   not the dashboard either. Without it, the hash can't be matched to an account, even by
--   trying every account id. The term is in the hash, so the same person's different
--   searches don't share anything that would tie them together. (A keyed hash with a
--   fixed-length secret in front is enough here: we need it to be one-way and unguessable,
--   not a message signature.)
-- * A term shows on the dashboard only once 3 or more different people asked for it:
--   interest_counts() leaves the rest out, so they never leave the database.
-- * Terms are cleaned on the phone (domain/interest.ts) and checked again here: lowercase,
--   trimmed, single spaces, 2–40 characters, letters and the punctuation in names only. So
--   anything with a digit, an @, a link, an email or a phone number is refused. Sites are a
--   domain name only, without digits. A term that fails is ignored, not an error.
-- * Only signed-in people are counted, as with feature_use (0018). Each person is counted
--   at most 30 times a day across all terms (one stuck screen can't swamp the numbers). That
--   cap is kept per keyed hash of (account, day), so it can't be tied to an account either,
--   and yesterday's are deleted.
-- * Old rows go: a term someone hasn't asked for in 180 days is deleted (every call to
--   count_interest() clears them), and the dashboard only counts the last 30 days.
-- * Only the server's secret key (the admin dashboard) reads the counts, through
--   interest_counts(), and only the ones 3+ people asked for. Nobody reads the table itself,
--   so people can't read anyone's terms, including their own.
--
-- Deleting an account leaves its hashed rows: they can't be tied back to it, and they go
-- after 180 days.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

-- The hashing secret: one row, made once, never replaced (replacing it would split every
-- person's count in two).
create table if not exists private.interest_secret (
  id     boolean primary key default true check (id),
  secret bytea not null check (octet_length(secret) = 32)
);
insert into private.interest_secret (id, secret)
  values (true, decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'))
  on conflict (id) do nothing;
revoke all on private.interest_secret from public, anon, authenticated, service_role;

-- Today's count per person, by keyed hash of (account, day).
create table if not exists private.interest_quota (
  who  text not null check (who ~ '^[0-9a-f]{64}$'),
  day  date not null,
  used integer not null default 0 check (used >= 0),
  primary key (who, day)
);
revoke all on private.interest_quota from public, anon, authenticated, service_role;

create table if not exists public.interest_terms (
  kind      text not null check (kind in ('search', 'restaurant', 'import_site', 'video_site')),
  term      text not null check (char_length(term) between 2 and 40),
  -- Keyed hash of (account, kind, term): counts people, can't be turned back into one.
  asker     text not null check (asker ~ '^[0-9a-f]{64}$'),
  first_day date not null,
  last_day  date not null,
  asks      integer not null default 1 check (asks >= 1),
  primary key (kind, term, asker)
);
create index if not exists interest_terms_last_day on public.interest_terms (last_day);

alter table public.interest_terms enable row level security;
-- No policies: nobody reads or writes it directly. count_interest() writes, interest_counts() reads.
revoke all on public.interest_terms from public, anon, authenticated, service_role;

-- The rules a term must meet (domain/interest.ts cleanTerm / siteOf).
create or replace function public.interest_term_ok(p_kind text, p_term text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_term is not null
    and char_length(p_term) between 2 and 40
    and p_term = lower(p_term)
    and p_term = btrim(p_term)
    and p_term !~ '\s\s'
    and p_term !~ '[0-9@/:\\#+=%]'
    and case
      when p_kind in ('import_site', 'video_site') then
        p_term ~ '^[a-z]([a-z-]*[a-z])?(\.[a-z]([a-z-]*[a-z])?)*\.[a-z]{2,}$'
      when p_kind in ('search', 'restaurant') then
        -- Starts with a letter; then letters, spaces and ' ’ & . - only. (Written as "no digits,
        -- punctuation or control characters" so accented letters pass whatever the locale.)
        p_term ~ '^[^[:space:][:punct:][:digit:][:cntrl:]]([^[:punct:][:digit:][:cntrl:]]|[''’&.-])*$'
        and p_term !~ 'www\.'
        -- Looks like a site ("allrecipes.com"): a dot then 2+ letters ending a word.
        and p_term !~ '\.[^[:space:][:punct:][:digit:][:cntrl:]]{2,}($|[ ''’&-])'
      else false
    end
$$;
revoke execute on function public.interest_term_ok(text, text) from public, anon;
grant execute on function public.interest_term_ok(text, text) to authenticated, service_role;

-- Count one term for whoever is signed in. An unknown kind is refused; a term that breaks
-- the rules, or a person over today's cap, is quietly ignored.
create or replace function public.count_interest(p_kind text, p_term text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_today  date := (now() at time zone 'utc')::date;
  v_secret bytea;
  v_used   integer;
begin
  if v_user is null then
    return;
  end if;
  if p_kind is null or p_kind not in ('search', 'restaurant', 'import_site', 'video_site') then
    raise exception 'Unknown kind: %', p_kind using errcode = '22023';
  end if;
  if not public.interest_term_ok(p_kind, p_term) then
    return;
  end if;
  select secret into v_secret from private.interest_secret where id;

  -- Today's cap: 30 terms per person.
  insert into private.interest_quota as q (who, day, used)
    values (encode(sha256(v_secret || convert_to('quota:' || v_user::text || ':' || v_today::text, 'UTF8')), 'hex'), v_today, 1)
  on conflict (who, day) do update
    set used = q.used + 1
    where q.used < 30
  returning used into v_used;
  if v_used is null then
    return;
  end if;

  insert into public.interest_terms as t (kind, term, asker, first_day, last_day, asks)
    values (
      p_kind,
      p_term,
      encode(sha256(v_secret || convert_to('term:' || v_user::text || ':' || p_kind || ':' || p_term, 'UTF8')), 'hex'),
      v_today,
      v_today,
      1
    )
  on conflict (kind, term, asker) do update
    set last_day = excluded.last_day,
        asks = least(t.asks + 1, 1000);

  -- Old rows go.
  delete from public.interest_terms where last_day < v_today - 180;
  delete from private.interest_quota where day < v_today;
end;
$$;
revoke execute on function public.count_interest(text, text) from public, anon;
grant execute on function public.count_interest(text, text) to authenticated;

-- For the dashboard (the server's secret key only): each term 3+ different people asked for
-- in the last p_days days (1–180, default 30), with how many people and how many times,
-- most asked first, at most 25 per kind.
create or replace function public.interest_counts(p_days integer default 30)
returns table (kind text, term text, people integer, asks integer)
language sql
stable
security definer
set search_path = ''
as $$
  select kind, term, people, asks
  from (
    select t.kind, t.term, count(*)::integer as people, sum(t.asks)::integer as asks,
           row_number() over (partition by t.kind order by count(*) desc, sum(t.asks) desc, t.term) as place
    from public.interest_terms t
    where t.last_day >= (now() at time zone 'utc')::date - least(greatest(coalesce(p_days, 30), 1), 180)
    group by t.kind, t.term
    having count(*) >= 3
  ) ranked
  where place <= 25
  order by kind, people desc, asks desc, term
$$;
revoke execute on function public.interest_counts(integer) from public, anon, authenticated;
grant execute on function public.interest_counts(integer) to service_role;

notify pgrst, 'reload schema';
