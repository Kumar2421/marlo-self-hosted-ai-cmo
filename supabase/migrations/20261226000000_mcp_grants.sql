-- MCP connection grants: one row per (user, assistant client). Supabase's OAuth server has no custom scopes,
-- so the permission level an assistant may use (read / write / publish) lives here and is read on every call.
-- Only the server (service role) reads or writes this table; users never touch it directly.

create table if not exists public.mcp_grants (
  user_id     uuid not null references auth.users(id) on delete cascade,
  client_id   text not null,
  client_name text,
  level       text not null default 'write' check (level in ('read', 'write', 'publish')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  primary key (user_id, client_id)
);

alter table public.mcp_grants enable row level security;
-- No policies: anon and authenticated get nothing; only the service role reads or writes.
revoke all on public.mcp_grants from anon, authenticated;
grant select, insert, update on public.mcp_grants to service_role;
