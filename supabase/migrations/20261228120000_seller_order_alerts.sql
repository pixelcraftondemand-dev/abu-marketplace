-- Phone alerts for sellers when an order comes in (server/sellerAlerts.ts).
--
-- push_devices: each phone that has the ABU app and allowed notifications, with the Firebase
-- Cloud Messaging token it gave us. One token belongs to one account at a time: when someone
-- else signs in on the same phone, the row moves to them.
--
-- seller_order_alerts: one row per order and seller once that seller has been alerted, so a
-- payment notice that arrives twice, or an order that goes through two paths, never buzzes the
-- same seller twice.
--
-- Safe to run more than once.

create table if not exists public.push_devices (
  token        text primary key,
  user_id      text not null,
  platform     text not null default 'android' check (platform in ('android', 'ios')),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists push_devices_user_id_idx on public.push_devices (user_id);

alter table public.push_devices enable row level security;

create table if not exists public.seller_order_alerts (
  order_id   text not null,
  owner_id   text not null,
  -- How the alert reached the seller: 'push', 'whatsapp', 'sms', or 'none' when nothing could.
  channel    text not null default 'none',
  created_at timestamptz not null default now(),
  primary key (order_id, owner_id)
);

alter table public.seller_order_alerts enable row level security;
