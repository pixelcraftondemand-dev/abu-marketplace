# Deployment

## Clerk environment variables

Set these in Vercel under **Project → Settings → Environment Variables** for Production (and
Preview if sign-in should work there):

| Variable | Used by | Required | Purpose |
| --- | --- | --- | --- |
| `VITE_CLERK_PUBLISHABLE_KEY` | Browser build | Yes | Publishes the Clerk instance to the page and the CSP. Inlined at build time. |
| `CLERK_SECRET_KEY` | API server | Yes | Verifies session tokens and answers the `/api/health` key check. |
| `CLERK_AUTHORIZED_PARTIES` | API server | No | Comma-separated origins whose sessions the API trusts. Both the apex and `www` host should be listed. |

Both keys must come from the **same Clerk instance**. The app reads them in one place
(`server/clerkKeys.ts`), and the browser, the CSP, and API token verification all use that
pair. If they disagree, sign-in appears to work but every signed-in API request returns 401.

`VITE_CLERK_PUBLISHABLE_KEY` is baked in during the build, so redeploy after changing it.
`CLERK_SECRET_KEY` is read at runtime, but redeploying is still the simplest way to make
sure every server instance has the new value.

## Database migrations

Production builds apply pending files in `supabase/migrations` before compiling the app.
`vercel.json` runs `npm run db:migrate && npm run build`; the migration script skips
Vercel preview deployments and otherwise runs `supabase db push --yes` against
`SUPABASE_DB_URL`. If the push fails, the build fails and the previous deployment keeps
serving, so the app is never released ahead of its schema. Production boot independently
refuses to start when its schema probe finds required order columns missing; development
and an unreadable database keep the warning-only behavior.

Set `SUPABASE_DB_URL` in Vercel under **Project → Settings → Environment Variables** for
**Production** only. Use the project's **session pooler** connection string from Supabase
(**Connect → Session pooler**), which looks like
`postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`.
This is a build-time secret and is never sent to the browser.

Do not use the transaction pooler (port 6543) for migrations. The Supabase CLI uses prepared
statements, and the transaction pooler can hand a build a server connection that already has
one with the same name, so the push fails with
`prepared statement "lrupsc_1_0" already exists (SQLSTATE 42P05)`. `scripts/db-url.mjs`
guards against this: when the URL points at `*.pooler.supabase.com:6543`, the migration
scripts switch it to the session pooler on port 5432 of the same host and say so in the build
log. To use a different address for migrations than the app uses, set
`SUPABASE_DB_MIGRATION_URL`; it wins over `SUPABASE_DB_URL` and is used exactly as given. The
direct `db.<project-ref>.supabase.co` address is IPv6-only on most plans, which Vercel builds
can't reach, so prefer the session pooler.

To apply migrations by hand, run:

```bash
SUPABASE_DB_URL='postgresql://…' npm run db:migrate
```

Set `SKIP_DB_MIGRATIONS=1` to let a build proceed without touching the database.

The **Migration history** workflow (`.github/workflows/migrations.yml`) fails when a
migration file exists but its version is absent from the remote history. Add
`SUPABASE_DB_URL` as a **GitHub Actions repository secret**; the workflow runs on pull
requests, pushes to `main`, a daily schedule and manual dispatch. PR and push runs check
the base/pre-push commit, because migrations added by the change are applied by the
deploy; the scheduled and manual runs check the full working tree. Run the same check
locally with `npm run db:check`.

## Removed variables

These are no longer read by the app and can be deleted from Vercel and local `.env` files:

- `CLERK_DEV_PUBLISHABLE_KEY`
- `CLERK_DEV_SECRET_KEY`
- `CLERK_USE_DEV_INSTANCE`
- Any `NEXT_PUBLIC_CLERK_*` fallbacks

## Verify the Clerk setup

`GET /api/health` makes one real Clerk call with the server key and is never cached:

```bash
curl -s https://abumarketplace.shop/api/health
```

```json
{
  "status": "healthy",
  "currency": "SLE",
  "clerkVerified": true
}
```

That is all the public sees. A signed-in admin (CMS → Diagnostics), or a developer running the
server locally, gets the full report:

```json
{
  "clerkError": null,
  "secretPrefix": "sk_live_",
  "secretLength": 52,
  "supabase": true,
  "orderSchema": { "status": "ok", "missing": [] },
  "uploads": { "storeLogo": "configured" }
}
```

`clerkVerified: false` means the secret was rejected; `clerkError` carries the short reason
(for example `Unauthorized`). Only the first 8 characters and the length of the secret are
returned, never the full key. Admins also see this failure in the app banner, and
`npm run doctor` reports it.

`orderSchema` reports the boot-time schema probe without issuing another database query.
Its `status` is `ok` when the live `orders`, `order_items` and `order_reviews` tables have
every column the checkout, fulfilment and rating code uses, and `drift` when they do not
(`missing` lists the table and columns). `unverified` means the check has not completed or the database could not be
read, and `disabled` means Supabase is not configured. The endpoint still returns HTTP 200
in every case, so uptime checks keep their existing meaning; alert on
`orderSchema.status == "drift"` to catch a deploy that landed ahead of its migration.
