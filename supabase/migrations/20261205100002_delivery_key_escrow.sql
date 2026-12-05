-- Delivery confirmation key and escrow release
-- Each order has a delivery key (hashed) that the buyer gives to the delivery person
-- in person. The rider/vendor enters it to confirm delivery and trigger fund release.

-- Add delivery key and escrow columns to orders table
alter table public.orders
  add column if not exists delivery_key_hash text,
  add column if not exists delivery_key_salt text,
  add column if not exists delivery_key_used_at timestamptz,
  add column if not exists delivery_key_attempts integer not null default 0,
  add column if not exists delivery_key_locked_until timestamptz,
  add column if not exists escrow_hold_id text,
  add column if not exists escrow_status text check (escrow_status in ('pending', 'held', 'released', 'refunded')),
  add column if not exists delivery_proof_url text,
  add column if not exists auto_release_at timestamptz,
  -- Captured when the vendor hands the parcel to a rider, so the buyer's tracker can
  -- name the vehicle as well as the person. Written by the status endpoint.
  add column if not exists rider_vehicle_plate text;

-- Add rider_locations table for live tracking
create table if not exists public.rider_locations (
  id bigserial primary key,
  order_id text not null references public.orders(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  accuracy double precision,
  timestamp timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists rider_locations_order_idx on public.rider_locations (order_id, timestamp desc);

-- Add order status history for audit trail
create table if not exists public.order_status_history (
  id bigserial primary key,
  order_id text not null references public.orders(id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_id text,
  actor_role text,
  created_at timestamptz not null default now()
);

create index if not exists order_status_history_order_idx on public.order_status_history (order_id, created_at desc);

-- Add escrow audit log
create table if not exists public.escrow_audit_log (
  id bigserial primary key,
  event_type text not null check (event_type in ('hold', 'release', 'refund', 'auto_release', 'dispute')),
  order_id text not null references public.orders(id) on delete cascade,
  hold_id text,
  amount numeric(12, 2),
  actor_id text,
  actor_role text,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists escrow_audit_log_order_idx on public.escrow_audit_log (order_id, created_at desc);

-- Add disputes table
create table if not exists public.disputes (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.orders(id) on delete cascade,
  opened_by text not null,
  opened_by_role text not null,
  reason text not null,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolution text,
  resolved_by text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists disputes_order_idx on public.disputes (order_id, created_at desc);
create index if not exists disputes_status_idx on public.disputes (status, created_at desc);

-- Enable RLS for all new tables
alter table public.rider_locations enable row level security;
alter table public.order_status_history enable row level security;
alter table public.escrow_audit_log enable row level security;
alter table public.disputes enable row level security;

-- Rider locations: only buyer, vendor, admin can view (enforced via API)
-- No direct client access
-- order_status_history: no direct client access
-- escrow_audit_log: no direct client access
-- disputes: no direct client access

-- Make PostgREST pick up the new tables and columns immediately.
notify pgrst, 'reload schema';