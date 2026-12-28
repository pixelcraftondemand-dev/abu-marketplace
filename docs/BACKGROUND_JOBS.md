# Background jobs

ABU runs its background work on a schedule. Supabase calls the site every 5 minutes, and each call
runs whatever is due. Vercel's daily cron at 6 AM is kept as a backup.

| Job | How often | What it does | Turn it off |
| --- | --- | --- | --- |
| Order sweep | every 5 minutes | Finishes payments, refunds and releases left unfinished; cancels unpaid online orders after 45 minutes and puts their stock back; nudges sellers to pack | (always on) |
| Pack nudges | inside the order sweep | Inbox message and email to a seller at 30 minutes, 90 minutes and one day after an order is paid (or placed, for Pay on Delivery) and still not packed. After the last one the buyer is told they can cancel | `ABU_PACK_REMINDER_MINUTES` |
| Stuck deliveries | hourly | A parcel with a rider for more than 24 hours and not delivered: one alert in Admin > Operations (Delivery Watch) and one email to the admins, once per order | `STUCK_DELIVERY_CHECK=off` |
| Anbarr Pay link reminders | daily, from 6 AM | Sellers with no approved Anbarr Pay link get an inbox message and email on January 15, 25 and 31, and on February 1 when their listings hide. Once each | `ANBARR_LINK_REMINDERS=off` |
| Low stock | daily, from 6 AM | A seller is told once when an item drops below 3, and once more when it sells out. Restocking resets it. The first run only notes what is already low, without sending anything | `LOW_STOCK_REMINDERS=off` |
| Empty stores, operations check-in | daily, from 6 AM | As before | `EMPTY_STORE_REMINDERS=off` |

All times are UTC, which is Freetown time.

## Safe to run twice

- Each block (every 5 minutes, hourly, daily) is claimed in the database before it runs
  (`claim_scheduled_job`), so Supabase, Vercel and a long-running server calling at the same moment
  run it once between them.
- Each reminder is written to `scheduled_sends` before it goes. The table's key refuses a second
  copy, so no seller gets the same message twice, even when two runs overlap. If nothing reached
  the seller (no inbox message saved and no email sent), the claim is given back and the next run
  tries again.
- A nudge that is late (the schedule was down) goes once, never as a burst: the next one waits for
  its own gap after it.

## Setting it up

1. Merge the pull request. The migration `20261228150000_scheduled_jobs.sql` runs with the deploy.
2. `CRON_SECRET` must be set in Vercel (at least 16 characters). It already is if Vercel's daily cron
   works.
3. In Supabase > Database > Extensions, turn on `pg_cron` and `pg_net`.
4. Copy `supabase/cron/orders_every_5_minutes.sql` into Supabase > SQL Editor, put your
   `CRON_SECRET` in the copy there (and your address if it is not `https://www.abumarketplace.shop`),
   and run it. The secret is kept in Supabase Vault; it never goes in the repository.
5. Check after 10 minutes: `select job, started_at, finished_at, summary from public.scheduled_job_runs;`

## Settings

All optional. A value that is missing or not understood uses the default.

| Setting | Default | Meaning |
| --- | --- | --- |
| `ABU_UNPAID_ORDER_MINUTES` | 45 | Minutes an online order waits for its payment before it is cancelled (15 to 1440). Service bookings keep their 7 days |
| `ABU_PACK_REMINDER_MINUTES` | 30,90,1440 | When to nudge a seller who has not packed, in minutes after payment |
| `ABU_STUCK_DELIVERY_HOURS` | 24 | Hours with a rider before a parcel is flagged |
| `ABU_LOW_STOCK_BELOW` | 3 | An item with fewer than this left is low |
| `ABU_ANBARR_REMINDER_DAYS` | 17,7,1,0 | Days before `ABU_ANBARR_GRACE_UNTIL` to remind sellers with no link |
| `ABU_DAILY_JOBS_HOUR` | 6 | Hour (UTC) from which the daily jobs run |

## Faster channels

Pack, low stock and link reminders go by inbox message and email. When phone alerts for sellers are
merged (pull request #24), one line in `server.ts` sends these nudges to the seller's phone too; see
`server/sellerNudges.ts`.
