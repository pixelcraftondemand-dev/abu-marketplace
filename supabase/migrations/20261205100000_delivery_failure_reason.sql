-- Delivery failure reason: recorded when a delivery cannot be completed,
-- so the buyer can see why their parcel has not been delivered.
alter table public.orders
  add column if not exists delivery_failure_reason text null;

notify pgrst, 'reload schema';
