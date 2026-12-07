-- Baseline: the tables that predate recorded migration history.
--
-- The hosted project was created before `supabase/migrations` existed, so its original
-- tables were never captured here. Later migrations alter them (`orders.buyer_email`,
-- `store_submissions.kind`, ...), which means a fresh database — the Docker stack, a new
-- project, a test container — failed on the first `db push` with "relation does not exist".
--
-- Everything below is `if not exists`, so running it against the hosted project is a
-- no-op. Columns that later migrations add are deliberately not repeated here: they stay
-- owned by the migration that introduced them.

create table if not exists public.vendor_stores (
  id text primary key,
  owner_id text,
  name text not null,
  slug text not null unique,
  description text,
  category text,
  city text,
  address text,
  phone text,
  is_verified boolean not null default false,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The merchant catalog. `store_id` points at the approved store's vendor_stores mirror;
-- catalog rows seeded before merchant self-service have no store and stay visible.
create table if not exists public.products (
  id text primary key,
  store_id text references public.vendor_stores (id) on delete cascade,
  seller_id text,
  title text not null,
  category text,
  price_sle numeric(12, 2) not null default 0,
  original_price_sle numeric(12, 2),
  stock_count integer not null default 0,
  is_active boolean not null default true,
  image_url text,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_store_idx
  on public.products (store_id, created_at desc);

-- Buyer orders. `tracking_number` is what a shopper quotes to support, so it is unique;
-- the order's own copy of the buyer's contact details survives profile changes.
create table if not exists public.orders (
  id text primary key,
  tracking_number text not null unique,
  buyer_id text,
  buyer_email text,
  recipient_name text,
  phone text,
  destination_id text,
  street_address text,
  landmark text,
  payment_method text,
  payment_status text,
  order_status text not null default 'placed',
  subtotal_sle numeric(12, 2) not null default 0,
  delivery_fee_sle numeric(12, 2) not null default 0,
  total_sle numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_created_idx
  on public.orders (created_at desc);

-- Store applications. The later migration of the same table only adds `kind`/`payload`
-- and rewrites the owner columns, so the original shape lives here.
create table if not exists public.store_submissions (
  id uuid primary key default gen_random_uuid(),
  owner_id text,
  owner_email text not null,
  owner_name text,
  name text not null,
  slug text not null,
  tagline text,
  description text,
  location_hub text,
  province text,
  street_address text,
  phone text not null,
  payout_provider text,
  payout_phone text,
  logo text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by text,
  reviewed_at timestamptz,
  created_store_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists store_submissions_status_idx
  on public.store_submissions (status, created_at desc);
create index if not exists store_submissions_owner_idx
  on public.store_submissions (owner_id);

-- The server reads and writes all of these with the service key, which bypasses RLS.
-- Enabling it keeps the anonymous role (granted select by the local bootstrap) from
-- reading buyer orders or unpublished catalog rows directly.
alter table public.vendor_stores enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.store_submissions enable row level security;

notify pgrst, 'reload schema';
