-- Rent it! database setup for "Want Rent it! in your city?"
-- Paste all of this into Supabase: SQL Editor → New query → Run. Safe to run again.
--
-- What it makes:
--   city_requests  one row per request. Nobody on the internet can read or change it:
--                  only the request-city function (supabase/functions/request-city) adds rows,
--                  and only you see them, in Table Editor.
--   leaderboard()  the "Most requested" list. Gives city names and counts, never emails.
--   city_rank()    used by request-city to say "You're #3 for Ithaca, NY".

create table if not exists public.city_requests (
  id            bigint generated always as identity primary key,
  place_id      text not null check (place_id ~ '^[A-Z]{2}:[a-z0-9 ]{1,80}$'),   -- "NY:ithaca", from assets/places.json
  place_name    text not null check (length(place_name) <= 100),                -- "Ithaca, NY"
  college       text check (length(college) <= 150),
  email         text check (email is null or (length(email) <= 254 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')),
  wants_updates boolean not null default false,
  consent_at    timestamptz,                         -- when they ticked "Email me when it launches there"
  device_hash   text not null,                       -- scrambled browser id: one vote per browser per city
  ip_hash       text not null,                       -- scrambled internet address: for rate limits, never the real address
  created_at    timestamptz not null default now()
);
create unique index if not exists city_requests_one_per_device on public.city_requests (place_id, device_hash);
create unique index if not exists city_requests_one_per_email on public.city_requests (place_id, lower(email)) where email is not null;
create index if not exists city_requests_by_ip on public.city_requests (ip_hash, created_at);
create index if not exists city_requests_by_place on public.city_requests (place_id);

-- Lock the table. With row level security on and no policies, the public keys can't touch it.
alter table public.city_requests enable row level security;
revoke all on public.city_requests from anon, authenticated;
-- request-city signs in as service_role. Newer Supabase projects don't give it new tables by itself.
grant select, insert on public.city_requests to service_role;

-- The "Most requested" list: counts only
create or replace function public.leaderboard(top int default 10)
returns table (place_id text, place_name text, requests bigint)
language sql stable security definer set search_path = public as $$
  select place_id, min(place_name), count(*)
  from city_requests group by place_id
  order by count(*) desc, min(place_name)
  limit least(greatest(top, 1), 50);
$$;
revoke all on function public.leaderboard(int) from public, anon, authenticated;
grant execute on function public.leaderboard(int) to anon, authenticated, service_role;

-- Where one city stands: its count and its place in the list (ties share a place)
create or replace function public.city_rank(p text)
returns table (requests bigint, rank bigint)
language sql stable security definer set search_path = public as $$
  with counts as (select place_id, count(*) n from city_requests group by place_id)
  select coalesce((select n from counts where place_id = p), 0),
         1 + (select count(*) from counts where n > coalesce((select n from counts where place_id = p), 0));
$$;
revoke all on function public.city_rank(text) from public, anon, authenticated;
grant execute on function public.city_rank(text) to service_role;
