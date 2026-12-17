-- Business tab: Google Business Profile numbers entered by hand (period totals, as the Performance tab shows them).
-- Used until Google grants API access. Read and written by the server through the service role only:
-- anon and authenticated get nothing. Additive. Apply BEFORE deploying the code that reads or saves them;
-- a missing table only makes the Business tab answer "Could not load business numbers".

create table if not exists public.gbp_manual_periods (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  project_id     uuid not null references public.projects(id) on delete cascade,
  period_start   date not null,
  period_end     date not null,
  profile_views  integer check (profile_views between 0 and 1000000),
  calls          integer check (calls between 0 and 1000000),
  website_clicks integer check (website_clicks between 0 and 1000000),
  directions     integer check (directions between 0 and 1000000),
  messages       integer check (messages between 0 and 1000000),
  bookings       integer check (bookings between 0 and 1000000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (period_end >= period_start),
  check (period_end - period_start <= 92),
  unique (project_id, period_start, period_end)
);

create index if not exists gbp_manual_periods_project_end_idx
  on public.gbp_manual_periods (project_id, period_end desc);

alter table public.gbp_manual_periods enable row level security;
-- No policies on purpose.
revoke all on public.gbp_manual_periods from public, anon, authenticated;
grant select, insert, update, delete on public.gbp_manual_periods to service_role;
