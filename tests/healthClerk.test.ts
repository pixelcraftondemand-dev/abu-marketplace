import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';

// Keep server.ts from binding a port; its default export is the Express app.
process.env.VERCEL = '1';
process.env.VITE_CLERK_PUBLISHABLE_KEY = 'pk_test_health_check';
// The ellipsis is the malformed character that real deployments had pasted in.
const malformedSecret = 'sk_live_12345678\u2026abcdef';
process.env.CLERK_SECRET_KEY = malformedSecret;

test('a malformed secret reports clerkVerified false and nothing about the setup', async () => {
  const { default: app } = await import('../server.ts');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') || '', /no-store/);

    // Visitors learn that the site is up and nothing about what runs behind it.
    assert.deepEqual(await res.json(), { status: 'healthy', currency: 'SLE', clerkVerified: false });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('internal faults never reach a reply, and a visitor\'s own mistakes still do', async () => {
  const { publicErrorText } = await import('../server/security.ts');
  for (const leak of [
    'duplicate key value violates unique constraint "orders_pkey"',
    'Could not find the table public.orders in the schema cache',
    'CLERK_SECRET_KEY contains a non-ASCII character',
    'fetch failed',
  ]) {
    assert.equal(publicErrorText(leak), 'Something went wrong. Please try again.');
  }
  assert.equal(publicErrorText('Please enter a delivery address'), 'Please enter a delivery address');
});
