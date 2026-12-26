// Picks the Postgres connection string the Supabase CLI uses for migrations.
//
// The CLI uses prepared statements. Supabase's transaction pooler (Supavisor on port 6543)
// hands each statement to whichever server connection is free, so a prepared statement made
// by one build can already exist on the connection the next build gets. The push then fails
// with `prepared statement "lrupsc_1_0" already exists (SQLSTATE 42P05)` and the deploy stops.
// The session pooler on the same host (port 5432) gives the CLI one server connection for the
// whole run, so prepared statements work there. The pooler is IPv4, which Vercel builds need;
// the direct db.<ref>.supabase.co host is IPv6 only on most plans.

const TRANSACTION_POOLER_PORT = '6543';
const SESSION_POOLER_PORT = '5432';

/** True for a Supabase pooler host, like aws-0-eu-west-2.pooler.supabase.com. */
function isSupabasePoolerHost(hostname) {
  return /(^|\.)pooler\.supabase\.com$/i.test(hostname);
}

/**
 * Returns { url, source, switched, host } for the migration run, or { error } when nothing is set.
 * SUPABASE_DB_MIGRATION_URL wins and is used exactly as given. Otherwise SUPABASE_DB_URL, then
 * DATABASE_URL, with a Supabase transaction pooler address moved to the session pooler port.
 * `host` is host:port only, safe to print; the URL itself carries the password and never is.
 */
export function migrationDbUrl(env = process.env) {
  const pick = (name) => {
    const value = (env[name] || '').trim();
    return value ? { name, value } : null;
  };
  const explicit = pick('SUPABASE_DB_MIGRATION_URL');
  const chosen = explicit || pick('SUPABASE_DB_URL') || pick('DATABASE_URL');
  if (!chosen) return { error: 'missing' };

  let parsed;
  try {
    parsed = new URL(chosen.value);
  } catch {
    // Not a URL the WHATWG parser reads (for example a key=value DSN): pass it through as is.
    return { url: chosen.value, source: chosen.name, switched: false, host: 'unparsed' };
  }

  let switched = false;
  if (!explicit && isSupabasePoolerHost(parsed.hostname) && parsed.port === TRANSACTION_POOLER_PORT) {
    parsed.port = SESSION_POOLER_PORT;
    // pgbouncer=true only matters to clients talking to a transaction pooler.
    parsed.searchParams.delete('pgbouncer');
    switched = true;
  }
  const url = switched ? parsed.toString() : chosen.value;
  return {
    url,
    source: chosen.name,
    switched,
    host: `${parsed.hostname}:${parsed.port || SESSION_POOLER_PORT}`,
  };
}
