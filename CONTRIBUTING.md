# Contributing to ABU Marketplace

Thanks for helping build Sierra Leone's marketplace. This guide covers the checks a change
must pass before it can land, and the conventions the codebase already follows.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting set up

Requirements: **Node 22+**. The repo ships both `bun.lock` and `package-lock.json`; Vercel
and CI install with Bun, so prefer `bun install` when you have it.

```bash
bun install            # or: npm install
cp .env.example .env   # fill in the values from the README
npm run dev            # http://localhost:3000
```

`npm run dev` starts `tsx server.ts`, which serves the API and the Vite dev server on the
same origin. You do not need real Supabase, Clerk, Resend or Gemini credentials just to run
the test suite — the tests stub those services.

See the [README](README.md) for the full environment variable list and architecture, and
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for the Clerk key pairing and Vercel setup.

## What to run before opening a pull request

The gates CI enforces are the same ones you can run locally. Run the ones that touch your
change, and the typecheck always:

```bash
npm run lint                                   # tsc --noEmit — the only lint gate
npm test                                       # every tests/*.test.ts
npm run test:<name>                            # one suite while iterating
```

For UI changes, also run the browser checks against a built bundle (see the README's
**Tests** section):

```bash
npm run test:browser:build
npx vite preview --config tests/browser/vite.config.ts --port 4173
MOCK_API=1 BASE_URL=http://localhost:4173 npm run test:browser
```

A pull request should not weaken a failing test to make it pass. If a change genuinely
alters expected behaviour, update the assertion in the same commit and explain why in the
description.

## Branching and commits

- Branch from `main`; keep branches focused on one change.
- Write commit subjects in the imperative mood and keep them specific
  (`fix: reject blank delivery details`, `feat: add health readiness probe`).
- Keep unrelated formatting or refactors out of a functional change — they make review
  harder and obscure the diff that matters.

## Code conventions

Match what the surrounding code already does rather than introducing a new pattern.

- **Server modules** live in `server/`, one concern per file (`orders.ts`, `mailer.ts`,
  `security.ts`). Route handlers stay thin; pricing, validation and persistence live in the
  module.
- **Pure helpers** live in `src/lib/` and are the preferred place for logic that can be
  unit-tested without a server.
- **Server-only secrets** (the Supabase service key, the Clerk secret) are read only in
  `server.ts` and `server/`. Never import them into `src/` — that code ships to the
  browser.
- **Comments explain why, not what.** The existing code documents the reason a rule exists
  (for example, why a status transition is refused). Follow that style.
- **No new global state.** `server.ts` holds small in-memory fallbacks; prefer the database
  for anything durable.

## Environment variables and secrets

Never commit a real key. Add new variables to `.env.example` with a short comment
describing their purpose, and document any that are required in the README table. Values in
`.env` are local only and must never be pushed.

## Tests

- New server logic belongs in a `tests/*.test.ts` file using the Node test runner via
  `tsx`, with no new framework.
- Add a named script to `package.json` (`"test:<name>"`) when you add a suite, so it can be
  run on its own and picked up by CI's expectations.
- Prefer small, deterministic tests. Stub external services rather than reaching the
  network.

## Pull request checklist

- [ ] `npm run lint` passes.
- [ ] The relevant `npm test` (or a focused `npm run test:<name>`) passes.
- [ ] New behaviour is covered by a test, or the change is explained in the description.
- [ ] No secrets, `.env` files or build output (`dist/`) are included.
- [ ] Documentation (README, `docs/`) is updated if behaviour, config or scripts changed.

## Reporting bugs and requesting features

Open an issue with:

- what you expected and what happened,
- steps to reproduce, and
- the environment (Node version, local vs. deployed, browser if it is a UI issue).

For security issues, do not open a public issue — use the repository's private
**Report a vulnerability** flow.
