# syntax=docker/dockerfile:1

# ABU Marketplace in one container: the Express API and the built single-page app are
# served by the same process. On Vercel the platform serves dist/ and only /api reaches
# the server; a container has no such platform, so server.ts serves dist/ in production.
#
# Bun is the runtime and installer because the repo is Bun-first (bun.lock is what Vercel
# and CI install from) and Bun runs the TypeScript entry directly — no tsx/tsc step.

# ---------- build ----------
FROM oven/bun:1-slim AS build
WORKDIR /app

# Install from the lockfile first so a source-only change reuses this layer.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# The Clerk publishable key is inlined into the browser bundle at build time (see
# vite.config.ts). Pass it as a build arg or sign-in will have no Clerk instance.
ARG VITE_CLERK_PUBLISHABLE_KEY=""
ENV VITE_CLERK_PUBLISHABLE_KEY=${VITE_CLERK_PUBLISHABLE_KEY}

COPY . .
RUN bun run build

# ---------- runtime ----------
FROM oven/bun:1-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000

# Production dependencies only; the server runs TypeScript directly under Bun.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

# Source the server needs at runtime, plus the built SPA.
COPY server.ts ./
COPY server ./server
COPY src ./src
COPY public ./public
COPY --from=build /app/dist ./dist

# The image runs as the unprivileged bun user, and the mock escrow provider mirrors refund
# holds into .local-escrow/, so that directory must be writable. Everything else is copied
# world-readable, so only this one needs the owner change.
RUN mkdir -p .local-escrow && chown -R bun:bun .local-escrow
USER bun

EXPOSE 3000

# /api/health is a liveness probe: it answers 200 even when Clerk or Supabase is
# misconfigured, so this checks that the process is serving, not that config is perfect.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Exec form so Bun is PID 1 and receives SIGTERM; server.ts closes the HTTP server and
# exits on SIGTERM/SIGINT.
CMD ["bun", "server.ts"]
