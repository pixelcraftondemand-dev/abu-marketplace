-- Embedded Anbarr Pay checkout: the Anbarr Pay page for this checkout that ABU may show in a frame
-- inside its own checkout. Null for older payments and for checkouts made without one.
alter table public.order_payments add column if not exists embed_url text;
