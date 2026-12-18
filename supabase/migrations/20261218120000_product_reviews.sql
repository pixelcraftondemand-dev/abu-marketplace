-- Buyer reviews of each product, written when a buyer rates a delivered order.
--
-- One row per product in the order, so a product page shows the stars and comments of
-- buyers who actually received that item. The primary key is (order_id, product_id):
-- rating an order again updates its rows instead of adding votes. Safe to run more than once.

create table if not exists public.product_reviews (
  order_id text not null references public.orders(id) on delete cascade,
  product_id text not null,
  store_id text,
  buyer_id text not null,
  rating integer not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  primary key (order_id, product_id)
);

create index if not exists product_reviews_product_idx
  on public.product_reviews (product_id, created_at desc);

alter table public.product_reviews enable row level security;

-- Only the server (secret key) reads and writes reviews. Buyers submit through the API,
-- which checks that the order is theirs and has been delivered.
