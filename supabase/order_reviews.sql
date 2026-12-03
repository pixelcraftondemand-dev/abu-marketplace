-- Buyer ratings for a delivered order, one row per store that sold in it.
--
-- The storefront's rating and review count are the average of these rows, so a score is
-- only ever made of buyers who received their goods. The primary key is (order_id,
-- store_id): rating an order again updates the existing row instead of adding a vote.
-- Safe to run more than once.

create table if not exists public.order_reviews (
  order_id text not null references public.orders(id) on delete cascade,
  -- The approved store that sold the item; seeded catalog lines belong to no store.
  store_id text not null,
  buyer_id text not null,
  rating integer not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  primary key (order_id, store_id)
);

create index if not exists order_reviews_store_idx
  on public.order_reviews (store_id, created_at desc);

alter table public.order_reviews enable row level security;

-- Only the server (secret key) reads and writes ratings. Buyers submit through the API,
-- which checks that the order is theirs and has been delivered.
