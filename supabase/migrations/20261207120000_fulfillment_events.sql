-- Tracking milestones now say which store's parcel moved and what happened at handover,
-- so the buyer's timeline can read "Handed to Musa Kamara (Kissy Electronics)" instead of
-- repeating the order status. Additive only: older rows and older servers keep working.
alter table public.order_status_history
  add column if not exists store_id text,
  add column if not exists message text;

create index if not exists order_status_history_store_idx
  on public.order_status_history (order_id, store_id, created_at desc);
