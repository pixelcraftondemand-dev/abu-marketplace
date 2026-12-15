-- Anbarr Pay wallets join Orange Money and Afrimoney as a way to pay an order online.
-- A wallet payment has no phone, so `phone` is stored empty for it.
alter table public.order_payments drop constraint if exists order_payments_method_check;
alter table public.order_payments
  add constraint order_payments_method_check check (method in ('anbarr', 'orange', 'afrimoney'));
