-- Customer reviews of artisans, written by the customer who hired them.
--
-- One row per booking, so nobody can vote twice for the same job. An artisan's stars are the
-- average of these rows and nothing else; with none, the shop shows 0.
-- Safe to run more than once.

create table if not exists public.service_reviews (
  id uuid primary key default gen_random_uuid(),
  -- The review goes when the booking goes: deleting an account removes both.
  booking_id uuid not null unique references public.service_bookings (id) on delete cascade,
  service_id text not null,
  customer_id text not null,
  rating integer not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

create index if not exists service_reviews_service_idx
  on public.service_reviews (service_id, created_at desc);
create index if not exists service_reviews_customer_idx
  on public.service_reviews (customer_id);

alter table public.service_reviews enable row level security;

-- Only the server (secret key) reads and writes reviews. Customers write theirs through the API,
-- which checks that the job was theirs and that it was done.
