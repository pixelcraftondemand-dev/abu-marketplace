-- Owners change the price, stock or description of an item or service they listed on their own.
-- Merged here in one step: the listing's stock lives in the same record, and a sale in the same
-- moment must not be undone by an edit.
create or replace function public.edit_listing(p_submission_id uuid, p_patch jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.store_submissions
    set payload = coalesce(payload, '{}'::jsonb) || p_patch,
        name = coalesce(p_patch ->> 'title', name),
        description = coalesce(p_patch ->> 'description', description),
        phone = coalesce(p_patch ->> 'phone', phone),
        logo = coalesce(p_patch ->> 'image', logo),
        updated_at = now()
    where id = p_submission_id and status = 'approved' and kind in ('product', 'service');
  return found;
end;
$$;

revoke all on function public.edit_listing(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.edit_listing(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
