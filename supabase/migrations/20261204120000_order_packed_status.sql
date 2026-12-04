-- Merchants now mark goods as packed before a courier collects them, so the per-store
-- fulfilment check must accept that stage as well as the later ones.
alter table public.order_items
  drop constraint if exists order_items_fulfillment_status_check;

alter table public.order_items
  add constraint order_items_fulfillment_status_check
  check (fulfillment_status in ('placed', 'packed', 'dispatched', 'delivered', 'cancelled'));
