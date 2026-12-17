-- Google Business Profile connection and daily numbers. Additive, hosted only.
-- Read and written by the server through the service role only: anon and authenticated get nothing.
-- Apply BEFORE deploying the code that connects Google Business Profile. Without it the connect flow
-- answers with an error and the Business tab keeps showing hand-entered numbers.
-- Tokens are never stored here: they live in Vault, referenced by the two secret ids (same as integration_connections).

create table if not exists public.gbp_connections (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users(id) on delete cascade,
  project_id               uuid not null references public.projects(id) on delete cascade,
  account_email            text,
  access_token_secret_id   uuid,
  refresh_token_secret_id  uuid,
  token_expiry             timestamptz,
  location_name            text check (location_name is null or location_name ~ '^locations/[0-9]+$'),
  location_title           text,
  status                   text not null default 'connected' check (status in ('connected', 'needs_reconnect')),
  api_state                text not null default 'unknown' check (api_state in ('unknown', 'ok', 'quota_zero', 'error')),
  last_error               text,
  last_synced_at           timestamptz,
  last_sync_attempt_at     timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (user_id, project_id)
);

create table if not exists public.gbp_daily_metrics (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  project_id    uuid not null references public.projects(id) on delete cascade,
  location_name text not null check (location_name ~ '^locations/[0-9]+$'),
  metric_date   date not null,
  metric        text not null check (metric in (
    'BUSINESS_IMPRESSIONS_DESKTOP_MAPS', 'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH',
    'BUSINESS_IMPRESSIONS_MOBILE_MAPS', 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH',
    'CALL_CLICKS', 'WEBSITE_CLICKS', 'BUSINESS_DIRECTION_REQUESTS',
    'BUSINESS_CONVERSATIONS', 'BUSINESS_BOOKINGS'
  )),
  value         integer not null check (value >= 0),
  updated_at    timestamptz not null default now(),
  unique (project_id, location_name, metric_date, metric)
);

create index if not exists gbp_daily_metrics_project_date_idx
  on public.gbp_daily_metrics (project_id, location_name, metric_date desc);

alter table public.gbp_connections enable row level security;
alter table public.gbp_daily_metrics enable row level security;
-- No policies on purpose.
revoke all on public.gbp_connections from public, anon, authenticated;
revoke all on public.gbp_daily_metrics from public, anon, authenticated;
grant select, insert, update, delete on public.gbp_connections to service_role;
grant select, insert, update, delete on public.gbp_daily_metrics to service_role;
