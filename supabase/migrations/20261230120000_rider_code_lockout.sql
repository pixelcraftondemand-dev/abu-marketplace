-- Rider delivery links: stop guessing of the six-digit code.
-- A rider's code opens one delivery, with the buyer's name, phone and address. Guessing used to be
-- limited only per server instance, which Vercel runs many of. Now each order counts its own wrong
-- codes in the database, and after too many it refuses every code for a while, the right one too,
-- so nobody can keep guessing. A right code clears the count.

alter table public.orders
  add column if not exists rider_code_misses integer not null default 0,
  add column if not exists rider_code_locked_until timestamptz;

-- One wrong code for one order, counted in one statement so requests at the same moment all count.
-- Returns when the order is locked until, or null when it is not locked.
create or replace function public.note_rider_code_miss(p_order_id text, p_max_misses integer, p_lock_minutes integer)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_locked timestamptz;
begin
  update public.orders
  set rider_code_misses = case when rider_code_misses + 1 >= p_max_misses then 0 else rider_code_misses + 1 end,
      rider_code_locked_until = case
        when rider_code_misses + 1 >= p_max_misses then now() + make_interval(mins => p_lock_minutes)
        else rider_code_locked_until
      end
  where id = p_order_id
    and (rider_code_locked_until is null or rider_code_locked_until <= now())
  returning rider_code_locked_until into v_locked;
  return case when v_locked > now() then v_locked else null end;
end;
$$;

revoke all on function public.note_rider_code_miss(text, integer, integer) from public, anon, authenticated;
grant execute on function public.note_rider_code_miss(text, integer, integer) to service_role;

notify pgrst, 'reload schema';
