import assert from 'node:assert/strict';
import test from 'node:test';
import { migrationDbUrl } from '../scripts/db-url.mjs';

const POOLER = 'aws-0-eu-west-2.pooler.supabase.com';

test('a transaction pooler address moves to the session pooler port, keeping user and password', () => {
  const got = migrationDbUrl({
    SUPABASE_DB_URL: `postgresql://postgres.abcd:p%40ss%23w0rd@${POOLER}:6543/postgres?pgbouncer=true&sslmode=require`,
  });
  assert.equal(got.switched, true);
  assert.equal(got.source, 'SUPABASE_DB_URL');
  assert.equal(got.host, `${POOLER}:5432`);
  const url = new URL(got.url);
  assert.equal(url.port, '5432');
  assert.equal(url.username, 'postgres.abcd');
  assert.equal(decodeURIComponent(url.password), 'p@ss#w0rd');
  assert.equal(url.searchParams.get('pgbouncer'), null);
  assert.equal(url.searchParams.get('sslmode'), 'require');
});

test('a session pooler or direct address is used exactly as given', () => {
  for (const value of [
    `postgresql://postgres.abcd:secret@${POOLER}:5432/postgres`,
    'postgresql://postgres:secret@db.abcd.supabase.co:5432/postgres',
    'postgresql://postgres:secret@db.abcd.supabase.co:6543/postgres',
  ]) {
    const got = migrationDbUrl({ SUPABASE_DB_URL: value });
    assert.equal(got.switched, false);
    assert.equal(got.url, value);
  }
});

test('SUPABASE_DB_MIGRATION_URL wins and is never rewritten', () => {
  const value = `postgresql://postgres.abcd:secret@${POOLER}:6543/postgres`;
  const got = migrationDbUrl({ SUPABASE_DB_MIGRATION_URL: value, SUPABASE_DB_URL: 'postgresql://x@y:5432/z' });
  assert.equal(got.source, 'SUPABASE_DB_MIGRATION_URL');
  assert.equal(got.switched, false);
  assert.equal(got.url, value);
});

test('DATABASE_URL is the fallback and gets the same pooler rule', () => {
  const got = migrationDbUrl({ DATABASE_URL: `postgres://postgres.abcd:secret@${POOLER}:6543/postgres` });
  assert.equal(got.source, 'DATABASE_URL');
  assert.equal(new URL(got.url).port, '5432');
});

test('nothing set is an error, and the printable host never holds the password', () => {
  assert.deepEqual(migrationDbUrl({}), { error: 'missing' });
  const got = migrationDbUrl({ SUPABASE_DB_URL: `postgresql://postgres.abcd:topsecret@${POOLER}:6543/postgres` });
  assert.ok(!got.host.includes('topsecret'));
});
