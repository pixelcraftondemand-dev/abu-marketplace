-- Scheduled jobs (server/scheduledJobs.ts, server/jobRuns.ts). Only the server reads or writes
-- these tables: row-level security is on with no policies, so browser keys see nothing.
-- Safe to run more than once.

-- One row per job: when its latest run started and finished, and what it did.
create table if not exists public.scheduled_job_runs (
  job text primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary jsonb
);
alter table public.scheduled_job_runs enable row level security;

-- Every scheduled message, written before it is sent. The key makes a second copy impossible,
-- even when two runs overlap: the second insert is refused.
create table if not exists public.scheduled_sends (
  job text not null,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (job, key)
);
create index if not exists scheduled_sends_sent_idx on public.scheduled_sends (sent_at);
alter table public.scheduled_sends enable row level security;

-- True for the one caller that may start `p_job` now: no run of it started in the last
-- `p_every_seconds`. Decided in one statement, so two schedulers calling at the same moment
-- get one true between them.
create or replace function public.claim_scheduled_job(p_job text, p_every_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed text;
begin
  insert into public.scheduled_job_runs as runs (job, started_at, finished_at, summary)
  values (p_job, now(), null, null)
  on conflict (job) do update
    set started_at = now(), finished_at = null, summary = null
    where runs.started_at <= now() - make_interval(secs => greatest(p_every_seconds, 0))
  returning job into v_claimed;
  return v_claimed is not null;
end;
$$;

revoke all on function public.claim_scheduled_job(text, integer) from public, anon, authenticated;
grant execute on function public.claim_scheduled_job(text, integer) to service_role;
