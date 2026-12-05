-- Notify the buyer from inside close_dispute, so a closed dispute can never lose its
-- buyer notice (or leave one behind if the close rolls back).
--
-- The parameter list changes, so the old signature is dropped first.

drop function if exists public.close_dispute(uuid, text, text, text, text, text, text, text, text);

create or replace function public.close_dispute(
  p_dispute_id uuid,
  p_dispute_status text,
  p_order_status text,
  p_escrow_status text,
  p_resolution text,
  p_actor_id text,
  p_actor_role text,
  p_escrow_event text,
  p_hold_id text,
  p_notification_title text,
  p_notification_body text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dispute public.disputes;
  v_order public.orders;
begin
  if p_dispute_status not in ('resolved', 'dismissed') then
    raise exception 'INVALID_DISPUTE_STATUS';
  end if;

  select * into v_dispute from public.disputes where id = p_dispute_id for update;
  if not found then
    raise exception 'DISPUTE_NOT_FOUND';
  end if;
  if v_dispute.status <> 'open' then
    raise exception 'DISPUTE_ALREADY_CLOSED';
  end if;

  select * into v_order from public.orders where id = v_dispute.order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  update public.disputes
    set status = p_dispute_status,
        resolution = nullif(p_resolution, ''),
        resolved_by = p_actor_id,
        resolved_at = now()
    where id = p_dispute_id;

  update public.orders
    set order_status = p_order_status,
        escrow_status = coalesce(p_escrow_status, escrow_status),
        updated_at = now()
    where id = v_order.id;

  insert into public.order_status_history (order_id, from_status, to_status, actor_id, actor_role)
  values (v_order.id, v_order.order_status, p_order_status, p_actor_id, p_actor_role);

  if p_escrow_event is not null and p_hold_id is not null then
    insert into public.escrow_audit_log (event_type, order_id, hold_id, actor_id, actor_role, metadata)
    values (
      p_escrow_event,
      v_order.id,
      p_hold_id,
      p_actor_id,
      p_actor_role,
      jsonb_build_object('disputeId', p_dispute_id, 'resolution', p_resolution)
    );
  end if;

  if v_order.buyer_id is not null and p_notification_title is not null then
    insert into public.notifications (user_id, type, title, body, link, entity_type, entity_id)
    values (
      v_order.buyer_id,
      'system',
      p_notification_title,
      coalesce(p_notification_body, ''),
      '/order/' || v_order.id,
      'order',
      v_order.id
    );
  end if;
end;
$$;

revoke all on function public.close_dispute(uuid, text, text, text, text, text, text, text, text, text, text) from public;
revoke all on function public.close_dispute(uuid, text, text, text, text, text, text, text, text, text, text) from anon;
revoke all on function public.close_dispute(uuid, text, text, text, text, text, text, text, text, text, text) from authenticated;
grant execute on function public.close_dispute(uuid, text, text, text, text, text, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
