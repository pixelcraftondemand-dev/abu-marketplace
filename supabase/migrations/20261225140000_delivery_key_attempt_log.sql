-- DealGuard delivery keys: keep a record of wrong keys and lockouts.
-- The verify endpoint writes one escrow_audit_log row for every wrong key ('key_wrong') and for
-- every wrong key that locks the order ('key_locked'). The typed key itself is never stored.
-- Keys now have six characters; five-character keys issued earlier still work. No column changes:
-- a six-character key's salt starts with 'k6.'.

alter table public.escrow_audit_log
  drop constraint if exists escrow_audit_log_event_type_check;

alter table public.escrow_audit_log
  add constraint escrow_audit_log_event_type_check
  check (event_type in ('hold', 'release', 'refund', 'auto_release', 'dispute', 'key_wrong', 'key_locked'));

create index if not exists escrow_audit_log_key_events_idx
  on public.escrow_audit_log (created_at desc)
  where event_type in ('key_wrong', 'key_locked');

notify pgrst, 'reload schema';
