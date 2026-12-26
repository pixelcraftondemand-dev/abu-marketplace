#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { migrationDbUrl } from './db-url.mjs';

// Preview deployments share the production database but are not releases, so they must
// not change its schema. Production builds run this before `vite build`; if the push
// fails the build fails and the previous deployment stays live.
const vercelEnv = process.env.VERCEL_ENV;
if (vercelEnv && vercelEnv !== 'production') {
  console.log(`[db:migrate] Skipping migrations for Vercel ${vercelEnv} deployment.`);
  process.exit(0);
}
if (process.env.SKIP_DB_MIGRATIONS === '1') {
  console.log('[db:migrate] Skipping migrations because SKIP_DB_MIGRATIONS=1.');
  process.exit(0);
}

const target = migrationDbUrl();
if (target.error) {
  console.error(
    '[db:migrate] Set SUPABASE_DB_URL (or DATABASE_URL) in the build environment so ' +
      'production builds can apply supabase/migrations.',
  );
  process.exit(1);
}
if (target.switched) {
  console.log(
    `[db:migrate] ${target.source} points at the Supabase transaction pooler (port 6543), which ` +
      'breaks the CLI\'s prepared statements; using the session pooler on port 5432 instead.',
  );
}
console.log(`[db:migrate] Applying migrations through ${target.host} (from ${target.source}).`);
const dbUrl = target.url;

// Pin the CLI so a new major release cannot change migration behaviour between deploys.
const cliVersion = process.env.SUPABASE_CLI_VERSION || '2.109.1';
const cliArgs = [
  'exec',
  '--yes',
  `--package=supabase@${cliVersion}`,
  '--',
  'supabase',
  'db',
  'push',
  '--db-url',
  dbUrl,
  // The baseline migration is dated before migrations already on the live database;
  // without this flag `db push` refuses to apply it and the build fails.
  '--include-all',
  '--yes',
];
const env = { ...process.env, npm_config_loglevel: 'silent' };
// Running npm's JS entry with the current node binary avoids the Windows .cmd shim and
// shell quoting; npm_execpath is set whenever this runs from an npm script.
const npmCli = process.env.npm_execpath;
const result = npmCli
  ? spawnSync(process.execPath, [npmCli, ...cliArgs], { stdio: 'inherit', env })
  : spawnSync('npx', cliArgs.slice(1), {
      stdio: 'inherit',
      env,
      shell: process.platform === 'win32',
    });

if (result.error) {
  console.error(`[db:migrate] Could not run the Supabase CLI: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('[db:migrate] supabase db push failed; refusing to deploy ahead of the schema.');
  process.exit(result.status ?? 1);
}
console.log('[db:migrate] Database migrations are up to date.');
