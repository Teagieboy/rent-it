-- Rent it! database setup for "Want Rent it! in your city?"
-- Paste this whole file into Supabase: SQL Editor → New query → Run. Safe to run again.
--
-- Who can see what:
--   Visitors: nothing. They can't read or write this table directly.
--   The request-city program (supabase/functions/request-city): saves requests, returns counts only.
--   You: everything, in the Supabase dashboard (Table Editor → city_requests).

create table if not exists public.city_requests (
  id            bigint generated always as identity primary key,
  place_id      text not null check (place_id ~ '^[A-Z]{2}:[a-z0-9 ]{1,80}$'),   -- e.g. NY:ithaca
  place_name    text not null check (length(place_name) <= 100),                -- e.g. Ithaca, NY
  college       text check (length(college) <= 150),
  email         text check (email is null or (length(email) <= 254 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$')),
  wants_updates boolean not null default false,
  consent_at    timestamptz,                                                    -- when they ticked "Email me"
  device_hash   text not null,          -- scrambled browser id: one request per city per browser
  ip_hash       text not null,          -- scrambled internet address: for the speed limit only
  created_at    timestamptz not null default now()
);

create unique index if not exists one_per_device on public.city_requests (place_id, device_hash);
create unique index if not exists one_per_email  on public.city_requests (place_id, lower(email)) where email is not null;
create index if not exists by_ip on public.city_requests (ip_hash, created_at);

-- Lock the table: row level security on, and no rules that let visitors in
alter table public.city_requests enable row level security;
revoke all on public.city_requests from anon, authenticated;

-- The "Most requested" list: city and count, never emails
create or replace function public.leaderboard(top int default 10)
returns table (place_id text, place_name text, requests bigint)
language sql stable set search_path = public as $$
  select place_id, max(place_name), count(*)
  from city_requests group by place_id
  order by count(*) desc, max(place_name)
  limit least(greatest(top, 1), 50)
$$;
revoke all on function public.leaderboard(int) from public, anon, authenticated;

-- Handy queries for you (copy one into a new SQL Editor tab when you need it):
--   Requests per city:   select * from leaderboard(50);
--   Emails for one city: select email, college, created_at from city_requests
--                        where place_id = 'NY:ithaca' and wants_updates order by created_at;
--   (Download as CSV from the results. Every launch email needs an unsubscribe line.)
