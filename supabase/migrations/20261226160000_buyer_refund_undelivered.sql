-- A buyer whose parcel has not arrived can take their money back themselves, a while after paying
-- (two hours unless ABU_BUYER_REFUND_AFTER_MINUTES says otherwise). Never once the delivery key
-- was given, once any part was handed over, once the money was paid out, while a report is open,
-- or for Pay on Delivery.
--
-- The step runs under the same lock on the order as `confirm_delivery`, so a refund and a handover
-- pressed in the same moment can never both happen: whichever comes second is refused.
--
-- Safe to run more than once.

-- When DealGuard started holding the money. The wait is counted from here.
alter table public.orders add column if not exists escrow_held_at timestamptz;

-- Orders paid before this column existed: the hold's own entry in the money history.
update public.orders o
  set escrow_held_at = h.held_at
  from (
    select order_id, min(created_at) as held_at
    from public.escrow_audit_log
    where event_type = 'hold'
    group by order_id
  ) h
  where o.id = h.order_id and o.escrow_held_at is null and o.escrow_hold_id is not null;

create or replace function public.refund_undelivered_order(
  p_order_id text,
  p_buyer_id text,
  p_wait_minutes integer,
  p_message text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.buyer_id is distinct from p_buyer_id then raise exception 'NOT_THE_BUYER'; end if;
  if v_order.order_status in ('cancelled', 'refunded') then raise exception 'ALREADY_CANCELLED'; end if;
  if v_order.order_status = 'disputed'
     or exists (select 1 from public.disputes where order_id = p_order_id and status = 'open') then
    raise exception 'IN_DISPUTE';
  end if;
  if v_order.order_status in ('delivered', 'completed') or v_order.delivery_key_used_at is not null then
    raise exception 'ALREADY_DELIVERED';
  end if;
  if v_order.kind <> 'goods' then raise exception 'NOT_A_PARCEL'; end if;
  if coalesce(v_order.payment_method, 'cash') = 'cash' then raise exception 'PAY_ON_DELIVERY'; end if;
  if v_order.escrow_status = 'released' then raise exception 'ALREADY_RELEASED'; end if;
  if not coalesce(v_order.escrow_status = 'held' and v_order.escrow_hold_id like 'anbarr:%', false) then
    raise exception 'NOT_HELD';
  end if;

  perform 1 from public.order_items where order_id = p_order_id for update;
  if exists (select 1 from public.order_items where order_id = p_order_id and fulfillment_status = 'delivered') then
    raise exception 'PART_DELIVERED';
  end if;
  if coalesce(v_order.escrow_held_at, v_order.created_at) + make_interval(mins => greatest(p_wait_minutes, 0)) > now() then
    raise exception 'TOO_SOON';
  end if;

  perform public.return_order_stock(p_order_id);
  update public.order_items set fulfillment_status = 'cancelled'
    where order_id = p_order_id and fulfillment_status <> 'cancelled';
  update public.orders
    set order_status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = 'buyer',
        cancel_reason = 'not_delivered',
        refunded_amount = total_sle,
        refund_due = true,
        updated_at = now()
    where id = p_order_id;
  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role, message)
  values (p_order_id, v_order.order_status, 'cancelled', p_buyer_id, 'buyer', p_message);

  return jsonb_build_object('amount', v_order.total_sle - v_order.refunded_amount, 'from', v_order.order_status);
end;
$$;

revoke all on function public.refund_undelivered_order(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.refund_undelivered_order(text, text, integer, text) to service_role;
