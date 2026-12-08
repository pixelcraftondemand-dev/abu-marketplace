-- Mobile-money payments through Anbarr Pay (server/payments.ts).
--
-- One row per payment attempt; the highest attempt is the order's current payment and its
-- state is mirrored onto orders.payment_status. Only the server (service role) reads or
-- writes these tables: RLS is on with no policies, so browser keys see nothing.
create table if not exists public.order_payments (
  checkout_id text primary key,
  order_id text not null references public.orders (id) on delete cascade,
  attempt integer not null check (attempt between 1 and 20),
  method text not null check (method in ('orange', 'afrimoney')),
  phone text not null,
  amount_minor bigint not null check (amount_minor > 0),
  status text not null check (status in
    ('awaiting_payment', 'processing', 'paid', 'failed', 'expired', 'cancelled', 'refunded')),
  payer_instruction text,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, attempt)
);

create index if not exists order_payments_order_idx
  on public.order_payments (order_id, attempt desc);

alter table public.order_payments enable row level security;

-- Webhook event ids already applied, so a redelivery changes nothing.
create table if not exists public.payment_webhook_events (
  event_id text primary key,
  received_at timestamptz not null default now()
);

alter table public.payment_webhook_events enable row level security;
