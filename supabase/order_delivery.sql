-- Delivery handover: who is carrying the parcel and who confirmed it arrived.
--
-- The merchant dashboard moves a store's lines from placed to dispatched to delivered.
-- These columns record the courier and the final confirmation on the order itself, so the
-- rider, the customer and the admin board all read one source of truth.
-- Safe to run more than once.

alter table public.orders
  -- The buyer's own mailbox for dispatch and delivery notices. The order keeps its own copy
  -- so a notice still reaches the shopper even if their account profile changes later.
  add column if not exists buyer_email text,
  add column if not exists rider_name text,
  add column if not exists rider_phone text,
  add column if not exists dispatched_at timestamptz,
  add column if not exists delivered_at timestamptz,
  -- 'customer' | 'rider' | 'merchant': who last said the parcel was handed over.
  add column if not exists delivery_confirmed_by text,
  add column if not exists delivery_confirmed_at timestamptz;

do $$
begin
  alter table public.orders
    add constraint orders_delivery_confirmed_by_check
    check (delivery_confirmed_by in ('customer', 'rider', 'merchant'));
exception
  when duplicate_object then null;
end $$;

-- The buyer's order list and the operations board both read by these.
create index if not exists orders_buyer_idx
  on public.orders (buyer_id, created_at desc);
create index if not exists orders_status_idx
  on public.orders (order_status, created_at desc);
