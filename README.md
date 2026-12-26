# ABU Marketplace

Sierra Leone's marketplace: one app with three experiences a visitor chooses once —
**Buying** (product catalog, cart, mobile-money checkout), **Services** (certified
artisans), and **Selling** (stores, listings, artisan offerings). Merchants apply, admins
review, and approved stores go live with their own storefront.

Prices are in SLE. Live at [abumarketplace.shop](https://abumarketplace.shop).

## Stack

| Layer | Choice |
| --- | --- |
| UI | React 19, Vite, Tailwind CSS 4, lucide-react, Recharts |
| Server | Express (`server.ts`), mounted as one Vercel function (`api/index.ts`) |
| Data | Supabase (Postgres + Storage), accessed with the server secret key only |
| Auth | Clerk (`@clerk/react` in the browser, `@clerk/backend` on the server) |
| Email | Resend HTTPS API, SMTP fallback, or logged-only when neither is set |
| AI | Google Gemini (`@google/genai`) for the chatbot and seller tools |

## Local setup

Requirements: **Node 22+**. The repo ships both `bun.lock` and `package-lock.json`; Vercel
and CI install with Bun, so prefer `bun install` when you have it.

```bash
bun install            # or: npm install
cp .env.example .env   # fill in the values described below
npm run dev            # http://localhost:3000
```

`npm run dev` starts `tsx server.ts`, which runs Vite in middleware mode and serves the
API on the same origin, so the browser and `/api/*` always share an origin locally.

## Environment variables

Set these in `.env` locally and in Vercel under **Settings → Environment Variables**.
`.env.example` carries the same list with comments.

### Required to run the app

| Variable | Used by | Notes |
| --- | --- | --- |
| `VITE_CLERK_PUBLISHABLE_KEY` | Browser build | Inlined at build time — redeploy after changing. Also feeds the CSP. |
| `CLERK_SECRET_KEY` | API | Verifies session tokens. Must come from the **same Clerk instance** as the publishable key. |
| `SUPABASE_URL` | API | Supabase project URL. |
| `SUPABASE_SECRET_KEY` | API | Service-role key. Server-only; never expose to the browser. |
| `SUPABASE_DB_URL` | Production build | Session pooler Postgres connection string (port 5432) used by `npm run db:migrate` to apply migrations before deploy. A transaction pooler address (port 6543) is switched to 5432. Build-time only; not read by the app. |

### Recommended

| Variable | Used by | Notes |
| --- | --- | --- |
| `CLERK_AUTHORIZED_PARTIES` | API | Comma-separated origins trusted for sessions. List both the apex and `www` hosts. |
| `APP_URL` | API | Canonical public URL used in self-referential links and emails. |
| `ADMIN_EMAILS` | API | Comma-separated addresses allowed to review store applications. Profiles with `role = 'admin'` also qualify. |

### Optional integrations

| Variable | Used by | Notes |
| --- | --- | --- |
| `RESEND_API_KEY`, `RESEND_FROM` | API | Preferred transactional email path. `RESEND_FROM` must be on a verified domain. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | API | Used when no Resend key is present. With neither configured, mail is logged and recorded instead of sent. |
| `GEMINI_API_KEY` | API | Chatbot and seller AI tools. |
| `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL` | API | Optional model overrides. |
| `IMAGEKIT_PRIVATE_KEY`, `IMAGEKIT_URL_ENDPOINT` | API | Merchant store-logo uploads. |
| `VITE_LISTING_IMAGE_CDN_BASE` | Browser build | Prefix for relative property/land/vehicle photo keys. |
| `PORT` | Server | Defaults to `3000`. |
| `DISABLE_HMR` | Dev server | Turns off Vite HMR (useful in constrained environments). |

Removed variables (`CLERK_DEV_PUBLISHABLE_KEY`, `CLERK_USE_DEV_INSTANCE`,
`NEXT_PUBLIC_CLERK_*`) are no longer read — see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Docker

Build a single image that serves the API and the built SPA on port 3000:

```bash
docker build \
  --build-arg VITE_CLERK_PUBLISHABLE_KEY="$VITE_CLERK_PUBLISHABLE_KEY" \
  -t abu-marketplace .
docker run --rm -p 3000:3000 --env-file .env abu-marketplace
```

The publishable key is inlined into the browser bundle at build time (exactly as on
Vercel), so rebuild the image after changing it. `CLERK_SECRET_KEY`, `SUPABASE_*` and the
other server variables are read at runtime from `--env-file` (or `-e`), not baked in.

The container builds `dist/` in a first stage and runs `server.ts` with Bun in a slim
runtime stage as the unprivileged `bun` user. Unlike Vercel, which serves the static bundle
itself, the container serves `dist/` from Express with SPA history fallback. `/api/health`
is the health check, and `docker stop` reaches the existing `SIGTERM` graceful-shutdown
handler.

### Compose: app + local database

`docker-compose.yml` starts four services: the app image, Postgres, PostgREST and a small
nginx proxy. The app has no Postgres driver — it reaches Supabase through PostgREST's HTTP
API — so a bare Postgres container would not be a database it can use. `db` stores the
data, `rest` serves it, `api` adds the `/rest/v1` prefix that supabase-js always requests
(a hosted project's gateway supplies it), and `app` is pointed at `api` instead of the
hosted project. `docker/initdb/00-roles.sql` creates the Supabase-style roles and
`auth.jwt()` helper that PostgREST and the RLS policies expect.

```bash
docker compose up --build
```

The app is on <http://localhost:3000>, Postgres on `5432` (for `psql`/`pg_dump`), and the
Supabase-style API on `54321`. Clerk keys, mail settings and the rest are read from `.env`
when it exists. `docker compose down` stops the stack; add `-v` to discard the database
volume.

**The local database starts empty** until the migrations are applied. `supabase/migrations`
begins with a baseline for the tables the hosted project predates, so the repo alone can
build a fresh database. Apply them in order once after the first start:

```bash
for file in supabase/migrations/*.sql; do
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d postgres < "$file"
done
```

Without them the stack still starts, but pages and endpoints that need data return their
usual "not configured"/error responses.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `npm start` | Express + Vite dev server on port 3000 |
| `npm run build` | Production bundle into `dist/` |
| `npm run preview` | Serve the built bundle |
| `npm run lint` | `tsc --noEmit` (the only lint gate) |
| `npm test` | Every `tests/*.test.ts` via `tsx --test` |
| `npm run test:<name>` | One suite, e.g. `test:store-lifecycle`, `test:deliveryLocation` |
| `npm run test:browser` | Playwright-driven experience checks against a built bundle |
| `npm run test:browser:build` | Builds the browser-check bundle with mocked APIs |
| `npm run doctor` | Probes a running deployment for API/health problems |
| `npm run sync:github` | Fetch and merge `origin/main` |

## Architecture

```
server.ts              Express app: API routes, Clerk token checks, static/Vite serving
api/index.ts           The Vercel function entry — re-exports the Express app
server/                Server modules
  orders.ts            Pricing, idempotent order ids, order persistence + read models
  merchant.ts          Store dashboard, catalog and fulfilment endpoints
  merchantApplications.ts  Apply / review / approve the store queue
  storeSubmissions.ts  Submission validation and lifecycle
  mailer.ts            Resend → SMTP → log fallback, with recorded messages
  aiTools.ts           Gemini helpers
  supabase.ts          Server-only Supabase client
  clerkKeys.ts         One source of truth for the Clerk key pair
  security.ts          CSP and request hardening
src/
  App.tsx              Page shell and cross-cutting app state
  components/          Views and modals (marketplace, stores, services, merchant, admin)
  hooks/               useCart, useStorefront, useVisibilityRefresh
  lib/                 Pure helpers: search, categories, pricing options, checkout rules…
  services/api.ts      Typed browser client for /api
  data/                Static location and listing reference data
supabase/migrations/ SQL migrations, applied by `supabase db push` during production builds
tests/                 Node test files plus tests/browser/ Playwright checks
```

### How a request flows

The browser talks only to `/api/*`. `server.ts` authenticates Clerk tokens for
account-scoped routes, reads and writes Supabase with the secret key, and never exposes
that key to the page. Public catalog routes (products, stores, services, locations) are
unauthenticated; everything touching a buyer's or merchant's own data requires a session.

In production `vercel.json` rewrites `/api/(.*)` to the single function and everything
else to `index.html`, so client-side routes (`/stores/<slug>`, `/services`, `/cms`) load
the SPA directly.

### Auth and the store lifecycle

Clerk owns identity. The browser gets a token via `getToken` and `services/api.ts`
attaches it. A signed-in account can:

1. apply for a store (validated by `storeSubmissions.ts`),
2. see the application and any review note in the in-app inbox,
3. once approved, run the store dashboard and list products.

Admins — `ADMIN_EMAILS` or `profiles.role = 'admin'` — get the review queue and CMS.
Approval is what promotes a store into the public directory and storefront.

### State on the client

`src/App.tsx` owns the page shell and the state shared across views. Self-contained
concerns live in hooks:

- `useCart` — cart lines, quantity edits, totals.
- `useStorefront` — filters, the open store's own catalog, and the URL sync that makes a
  filtered storefront linkable (`/stores/<slug>?q=…&category=…`).
- `useVisibilityRefresh` — re-reads data on tab focus and once a minute, so an admin
  decision lands without a reload.

Catalog data comes from the API; nothing is seeded client-side.

## Tests

Unit and integration tests use the Node test runner through `tsx`, so there is no extra
framework:

```bash
npm test               # everything in tests/*.test.ts
npm run test:store-logo
```

They cover the store lifecycle and approval queue, Clerk key handling and session
rejection, order pricing and idempotency, checkout validation, delivery-location
detection, product options, uploads and diagnostics, and the merchant dashboard.

Browser checks build the app with Clerk stubbed and APIs mocked (`MOCK_API=1`), then drive
it with Playwright:

```bash
npm run test:browser:build
npx vite preview --config tests/browser/vite.config.ts --port 4173
MOCK_API=1 BASE_URL=http://localhost:4173 npm run test:browser
```

CI (`.github/workflows/ci.yml`) runs four jobs on Node 22 with Bun — a `static` job
(typecheck, production build, and a non-blocking production dependency audit), a `test`
job (the full suite), a `browser` job (the Playwright experience checks), and a `docker`
job that builds the image and smoke-tests `/api/health` from a running container — plus a
single `CI` aggregator job. Require **CI** in branch protection so the required list does
not need updating when a job is added.

After a successful non-preview deploy, **Deploy verification**
(`.github/workflows/deploy.yml`) runs the `doctor` script in `--live-only` mode against the
deployment URL Vercel reports. It fails the check when sign-in, Supabase, the approval
queue or the public store directory is unhealthy, and uploads `doctor-report.json`. Run
the same probe manually against any URL with **Run workflow**, or locally with
`npm run doctor -- --url <url> --live-only`.

Deployment details — Clerk key pairing, `/api/health` verification, and Vercel setup —
are in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for local setup, the checks a change must pass,
and the conventions the codebase follows. Everyone taking part agrees to the
[Code of Conduct](CODE_OF_CONDUCT.md).
