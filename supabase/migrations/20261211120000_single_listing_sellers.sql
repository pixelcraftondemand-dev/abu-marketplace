-- People who list a single product have no store, so their sales were saved without a
-- seller and nobody was told. A sale now carries the listing's own id in `store_id`;
-- this gives the sales made before that the same link, so their sellers can see them.
-- Safe to run more than once: it only fills rows that have no seller.
update public.order_items as item
set store_id = listing.created_store_id
from public.store_submissions as listing
where item.store_id is null
  and listing.kind = 'product'
  and listing.status = 'approved'
  and listing.created_store_id is not null
  and listing.created_store_id = item.product_id;
