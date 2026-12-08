import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test, { after, beforeEach } from 'node:test';
import express from 'express';
import { clearRiderPositionsForStatus } from '../server/riderTracking.ts';

/**
 * The status route in server.ts is behind a Clerk session, so this mounts the same
 * production helper (clearRiderPositionsForStatus) behind a real HTTP endpoint and a fake
 * Supabase REST backend. What is exercised is the contract the route relies on: which
 * statuses delete the courier trail and which leave it alone.
 */

interface FakeRequest {
  method: string;
  table: string;
  query: URLSearchParams;
  body: any;
}

const requests: FakeRequest[] = [];
let deleteStatus = 204;

const realFetch = globalThis.fetch;
const realConsoleError = console.error;

globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  // The test's own HTTP call must reach the Express server, not this fake database.
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
    return realFetch(input, init);
  }
  const request: FakeRequest = {
    method: (init.method || 'GET').toUpperCase(),
    table: url.pathname.split('/').filter(Boolean).pop() || '',
    query: url.searchParams,
    body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
  };
  requests.push(request);
  const status = request.method === 'DELETE' ? deleteStatus : 200;
  const body = status === 204 ? null : JSON.stringify({ message: 'unexpected request' });
  return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

after(() => {
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
});

beforeEach(() => {
  requests.length = 0;
  deleteStatus = 204;
  console.error = () => {};
  process.env.SUPABASE_URL = 'http://supabase.test';
  process.env.SUPABASE_SECRET_KEY = 'service-role-test-key';
});

/** Mounts the production cleanup contract on an ephemeral port. */
async function startStatusRoute() {
  const app = express();
  app.use(express.json());
  app.patch('/api/orders/:orderId/status', async (req, res) => {
    const status = typeof req.body?.status === 'string' ? req.body.status : '';
    const cleared = await clearRiderPositionsForStatus(req.params.orderId, status);
    res.json({ success: true, status, cleared });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const close = () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  return { port, close };
}

test('cancelling a delivery deletes the courier trail over HTTP', async () => {
  const { port, close } = await startStatusRoute();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/orders/ord-cancel-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; cleared: boolean };
    assert.equal(body.success, true);
    assert.equal(body.cleared, true);

    const deletes = requests.filter((request) => request.method === 'DELETE');
    assert.equal(deletes.length, 1);
    assert.equal(deletes[0].table, 'rider_locations');
    assert.equal(deletes[0].query.get('order_id'), 'eq.ord-cancel-1');
  } finally {
    await close();
  }
});

test('a refunded delivery deletes the courier trail too', async () => {
  const { port, close } = await startStatusRoute();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/orders/ord-refund-1/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'refunded' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { cleared: boolean };
    assert.equal(body.cleared, true);

    const deletes = requests.filter((request) => request.method === 'DELETE');
    assert.equal(deletes.length, 1);
    assert.equal(deletes[0].query.get('order_id'), 'eq.ord-refund-1');
  } finally {
    await close();
  }
});

test('a delivered delivery keeps its trail for the buyer and any dispute', async () => {
  const { port, close } = await startStatusRoute();
  try {
    for (const status of ['delivered', 'in_transit', 'packed', 'completed']) {
      const res = await fetch(`http://127.0.0.1:${port}/api/orders/ord-keep-1/status`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { cleared: boolean };
      assert.equal(body.cleared, false, `${status} must not clear the trail`);
    }
    assert.equal(requests.filter((request) => request.method === 'DELETE').length, 0);
  } finally {
    await close();
  }
});

test('a failed delete is reported without failing the status change', async () => {
  deleteStatus = 500;
  const { port, close } = await startStatusRoute();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/orders/ord-cancel-2/status`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; cleared: boolean };
    assert.equal(body.success, true);
    assert.equal(body.cleared, false);
    assert.equal(requests.filter((request) => request.method === 'DELETE').length, 1);
  } finally {
    await close();
  }
});
