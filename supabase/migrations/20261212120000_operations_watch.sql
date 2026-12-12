-- The operations watch (server/ops.ts): what it noticed, the alerts it raised, the
-- addresses it shut out and what admins did about them. Only the server reads or writes
-- these tables: row-level security is on with no policies, so browser keys see nothing.
create table if not exists public.ops_signals (
  id bigint generated always as identity primary key,
  kind text not null,
  ip text not null,
  path text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists ops_signals_kind_ip_idx on public.ops_signals (kind, ip, created_at desc);
create index if not exists ops_signals_created_idx on public.ops_signals (created_at desc);
alter table public.ops_signals enable row level security;

create table if not exists public.ops_alerts (
  id text primary key default ('ops-' || replace(gen_random_uuid()::text, '-', '')),
  unit text not null,
  rule text not null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null,
  detail text not null,
  advice text not null,
  subject text not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  hits integer not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by text,
  note text
);
create unique index if not exists ops_alerts_one_open_idx on public.ops_alerts (rule, subject) where status = 'open';
create index if not exists ops_alerts_recent_idx on public.ops_alerts (status, last_at desc);
alter table public.ops_alerts enable row level security;

create table if not exists public.ops_blocks (
  ip text primary key,
  reason text not null,
  until timestamptz not null,
  created_by text not null,
  created_at timestamptz not null default now()
);
alter table public.ops_blocks enable row level security;

create table if not exists public.ops_actions (
  id bigint generated always as identity primary key,
  admin text not null,
  action text not null,
  target text,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists ops_actions_recent_idx on public.ops_actions (created_at desc);
alter table public.ops_actions enable row level security;

create table if not exists public.ops_state (
  key text primary key,
  value text not null
);
alter table public.ops_state enable row level security;
