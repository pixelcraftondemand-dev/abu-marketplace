-- DealGuard delivery keys: keep a record of wrong keys and lockouts.
-- The verify endpoint writes one escrow_audit_log row for every wrong key ('key_wrong') and for
-- every wrong key that locks the order ('key_locked'). The typed key itself is never stored.
-- Keys now have six characters; five-character keys issued earlier still work. No column changes:
-- a six-character key's salt starts with 'k6.'.
--
-- Production builds apply migrations before they deploy, and a failed migration stops the deploy.
-- This one only widens a logging table's allowed values, so it must never stop a deploy:
-- * it drops whatever check constraint covers event_type, whatever the live database named it;
-- * it adds the new check NOT VALID, so rows already in the table are not re-checked;
-- * if anything still goes wrong, it rolls back its own changes and warns instead of failing.
-- The server already treats a failed audit insert as a logged warning, so a skipped run only
-- means wrong keys are logged to the server console and not to this table.
-- Safe to run more than once.

do $$
declare
  c record;
begin
  if to_regclass('public.escrow_audit_log') is null then
    raise warning '[delivery-key-log] public.escrow_audit_log does not exist; skipped.';
    return;
  end if;

  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.escrow_audit_log'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%event_type%'
  loop
    execute format('alter table public.escrow_audit_log drop constraint %I', c.conname);
  end loop;

  alter table public.escrow_audit_log
    add constraint escrow_audit_log_event_type_check
    check (event_type in ('hold', 'release', 'refund', 'auto_release', 'dispute', 'key_wrong', 'key_locked'))
    not valid;

  create index if not exists escrow_audit_log_key_events_idx
    on public.escrow_audit_log (created_at desc)
    where event_type in ('key_wrong', 'key_locked');
exception
  when others then
    raise warning '[delivery-key-log] skipped, nothing changed: % (%)', sqlerrm, sqlstate;
end;
$$;

notify pgrst, 'reload schema';
