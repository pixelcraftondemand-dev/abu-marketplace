-- Runs ABU's scheduled jobs every 5 minutes from Supabase (docs/BACKGROUND_JOBS.md).
--
-- This is NOT a migration: it needs your secret, so it is run by hand, once, in Supabase > SQL
-- Editor, after the pull request that adds /api/cron/orders is live. Paste it there and put the
-- secret in that copy only, never in this file.
--
-- Before running it:
--   1. Supabase > Database > Extensions: turn on pg_cron and pg_net.
--   2. Replace the two values below:
--        - the address of your live site, ending in /api/cron/orders
--        - the CRON_SECRET you set in Vercel (the same one Vercel's daily cron uses)
--
-- The secret is kept in Supabase Vault, not in the schedule itself. Running this file again
-- replaces both values and the schedule, so it is also how you change them later.

-- 1. The address and the secret, in Vault.
do $$
declare
  v_url text := 'https://www.abumarketplace.shop/api/cron/orders';
  v_secret text := 'PASTE_YOUR_CRON_SECRET_HERE';
begin
  if v_secret = 'PASTE_YOUR_CRON_SECRET_HERE' or length(v_secret) < 16 then
    raise exception 'Put your CRON_SECRET (at least 16 characters) in v_secret first.';
  end if;
  delete from vault.secrets where name in ('abu_cron_url', 'abu_cron_secret');
  perform vault.create_secret(v_url, 'abu_cron_url', 'Address Supabase calls every 5 minutes');
  perform vault.create_secret(v_secret, 'abu_cron_secret', 'CRON_SECRET for ABU scheduled jobs');
end;
$$;

-- 2. The schedule. An earlier one with the same name is replaced.
select cron.unschedule(jobid) from cron.job where jobname = 'abu-orders-every-5-minutes';

select cron.schedule(
  'abu-orders-every-5-minutes',
  '*/5 * * * *',
  $$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'abu_cron_url'),
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'abu_cron_secret')
    ),
    timeout_milliseconds := 55000
  );
  $$
);

-- To check it later:
--   select * from cron.job_run_details order by start_time desc limit 10;   -- did the schedule fire
--   select id, status_code, left(content, 300) from net._http_response order by id desc limit 10;  -- what ABU answered
--   select job, started_at, finished_at, summary from public.scheduled_job_runs;  -- what each job did
-- To stop it:
--   select cron.unschedule('abu-orders-every-5-minutes');
