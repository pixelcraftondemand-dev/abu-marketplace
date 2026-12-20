-- Artisan bookings: one row per request a signed-in customer sends to an artisan.
--
-- Until now a booking only lived in the server's memory and was lost on every deploy. The
-- row keeps what the customer asked for and who was told: the artisan's inbox note and
-- email. A request that reached nobody is kept as 'undelivered', so support can follow up.
--
-- This app authenticates with Clerk, so people are Clerk ids (`user_...`) stored as text,
-- like orders.buyer_id and notifications.user_id. Safe to run more than once.

create table if not exists public.service_bookings (
  id uuid primary key default gen_random_uuid(),
  service_id text not null,
  service_title text not null,
  -- The artisan who listed the service; null for a listing nobody owns.
  artisan_id text,
  artisan_email text,
  customer_id text not null,
  customer_name text not null,
  customer_phone text not null,
  location text not null,
  preferred_time text,
  issue_description text,
  callout_fee numeric(14, 2) not null check (callout_fee >= 0),
  currency text not null default 'SLE',
  status text not null default 'requested',
  told_inbox boolean not null default false,
  told_email text not null default 'none',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.service_bookings
  drop constraint if exists service_bookings_status_check;
alter table public.service_bookings
  add constraint service_bookings_status_check check (status in (
    'requested', 'undelivered', 'accepted', 'declined', 'completed', 'cancelled'
  ));

alter table public.service_bookings
  drop constraint if exists service_bookings_told_email_check;
alter table public.service_bookings
  add constraint service_bookings_told_email_check check (told_email in ('none', 'sent', 'logged', 'failed'));

create index if not exists service_bookings_artisan_idx
  on public.service_bookings (artisan_id, created_at desc);
create index if not exists service_bookings_customer_idx
  on public.service_bookings (customer_id, created_at desc);

alter table public.service_bookings enable row level security;

-- Only the server (secret key) reads and writes bookings. Customers book through the API,
-- which checks they are signed in and that the artisan is listed.
