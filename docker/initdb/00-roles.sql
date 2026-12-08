-- Local database bootstrap. Postgres runs this once, on an empty data volume, as the
-- superuser and before anything else.
--
-- The hosted project provides these roles and the `auth` schema; a plain Postgres
-- container does not. Without them PostgREST cannot switch to its anonymous role and the
-- RLS policies in supabase/migrations (which call auth.jwt()) cannot be created.

do $$
begin
  -- PostgREST connects as `postgres` and then appears as one of these roles, based on the
  -- JWT it was given. `service_role` is what the server-side supabase-js client sends, and
  -- it is trusted like Supabase's own: it skips RLS, so every route keeps working without
  -- the browser ever holding a token.
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

create schema if not exists auth;

-- Supabase exposes the decoded JWT claims to SQL as auth.jwt(); PostgREST sets the
-- `request.jwt.claims` setting on every request. Auth is Clerk-based here, so `sub` is a
-- Clerk user id, which is exactly what the policies compare against owner_id.
create or replace function auth.jwt() returns jsonb
  language sql
  stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create or replace function auth.uid() returns text
  language sql
  stable
as $$
  select nullif(auth.jwt() ->> 'sub', '')
$$;

revoke all on schema auth from public;
grant usage on schema auth to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;

-- Defaults apply to objects the superuser creates later, which covers a schema restored
-- from a dump. service_role bypasses row level security but still needs object privileges.
alter default privileges in schema public grant select on tables to anon, authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;
