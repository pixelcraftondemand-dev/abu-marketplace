#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { migrationDbUrl } from './db-url.mjs';

// Checks that migration versions present in the repository are recorded in the remote
// `supabase_migrations.schema_migrations` table. A local-only version means a deploy (or a
// hand-run migration) never reached the database that production uses.
const MIGRATIONS_DIR = 'supabase/migrations';
const VERSION_FILE = /^(\d{14})_.*\.sql$/;

function fail(message) {
  console.error(`[db:check] ${message}`);
  process.exit(1);
}

const args = process.argv.slice(2);
let ref = null;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--ref') {
    ref = args[i + 1] ?? null;
    i += 1;
  } else if (args[i].startsWith('--ref=')) {
    ref = args[i].slice('--ref='.length);
  } else {
    fail(`Unknown argument: ${args[i]}`);
  }
}

const target = migrationDbUrl();
if (target.error) {
  fail('Set SUPABASE_DB_URL (or DATABASE_URL) so the remote migration history can be read.');
}
// Same pooler rule as db:migrate: `supabase migration list` uses prepared statements too.
const dbUrl = target.url;

function versionsFromText(text) {
  return text
    .split(/\r?\n/)
    .map((line) => path.basename(line.trim()))
    .flatMap((name) => {
      const match = VERSION_FILE.exec(name);
      return match ? [match[1]] : [];
    });
}

function localVersions() {
  if (!ref) {
    let names;
    try {
      names = fs.readdirSync(MIGRATIONS_DIR).join('\n');
    } catch {
      fail(`Could not read ${MIGRATIONS_DIR}.`);
    }
    return versionsFromText(names);
  }

  try {
    return versionsFromText(
      execFileSync('git', ['ls-tree', '-r', '--name-only', ref, '--', MIGRATIONS_DIR], {
        encoding: 'utf8',
      }),
    );
  } catch {
    fail(`Could not read ${MIGRATIONS_DIR} at git ref "${ref}". Check out full history.`);
  }
}

const local = localVersions().sort();
if (local.length === 0) fail(`No migration files found at ${ref || MIGRATIONS_DIR}.`);

// Pin the CLI to the version the deploy build uses.
const cliVersion = process.env.SUPABASE_CLI_VERSION || '2.109.1';
const cliArgs = [
  'exec',
  '--yes',
  `--package=supabase@${cliVersion}`,
  '--',
  'supabase',
  'migration',
  'list',
  '--db-url',
  dbUrl,
  '--output-format',
  'json',
];
const env = { ...process.env, npm_config_loglevel: 'silent' };
const npmCli = process.env.npm_execpath;
const result = npmCli
  ? spawnSync(process.execPath, [npmCli, ...cliArgs], { encoding: 'utf8', env })
  : spawnSync('npx', cliArgs.slice(1), {
      encoding: 'utf8',
      env,
      shell: process.platform === 'win32',
    });

if (result.error) fail(`Could not run the Supabase CLI: ${result.error.message}`);
if (result.status !== 0) {
  process.stderr.write(result.stderr || '');
  fail(`supabase migration list exited with code ${result.status}.`);
}

// The CLI prints a status line before the JSON document.
const stdout = result.stdout || '';
const start = stdout.indexOf('{');
const end = stdout.lastIndexOf('}');
if (start === -1 || end === -1) fail('Could not read the remote migration history.');

let history;
try {
  history = JSON.parse(stdout.slice(start, end + 1));
} catch {
  fail('Could not parse the remote migration history.');
}

const remote = new Set(
  (Array.isArray(history.migrations) ? history.migrations : [])
    .map((entry) => String(entry.remote ?? '').trim())
    .filter(Boolean),
);

const missing = local.filter((version) => !remote.has(version));
if (missing.length > 0) {
  console.error(
    `[db:check] ${missing.length} migration(s) exist at ${ref || 'HEAD'} but are not recorded remotely:`,
  );
  for (const version of missing) console.error(`  - ${version}`);
  console.error(
    '[db:check] Apply them with `supabase db push` (or `npm run db:migrate`) before treating the schema as deployed.',
  );
  process.exit(1);
}

console.log(
  `[db:check] All ${local.length} migration(s) at ${ref || 'HEAD'} are recorded in the remote history.`,
);
