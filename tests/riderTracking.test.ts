import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import {
  clearRiderPositionHistory,
  getLatestRiderPosition,
  getRiderPositionHistory,
  recordRiderPosition,
  storeRiderPosition,
} from '../server/riderTracking.ts';
import { runCode } from '../server/riderRuns.ts';

interface FakeRequest {
  method: string;
  table: string;
  query: URLSearchParams;
  body: any;
}

interface FakeResult {
  status?: number;
  body?: unknown;
}

const requests: FakeRequest[] = [];
let respond: (request: FakeRequest) => FakeResult = () => ({
  status: 500,
  body: { message: 'unexpected request' },
});

const realFetch = globalThis.fetch;
const realConsoleError = console.error;

// The module talks to Supabase through the REST client, so a fake fetch lets the tests
// assert both what is stored and how every failure is reported back to the caller.
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const request: FakeRequest = {
    method: (init.method || 'GET').toUpperCase(),
    table: url.pathname.split('/').filter(Boolean).pop() || '',
    query: url.searchParams,
    body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
  };
  requests.push(request);
  const result = respond(request);
  const status = result.status ?? 200;
  return new Response(status === 204 ? null : JSON.stringify(result.body ?? null), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}) as typeof fetch;

after(() => {
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
});

beforeEach(() => {
  requests.length = 0;
  console.error = () => {};
  process.env.SUPABASE_URL = 'http://supabase.test';
  process.env.SUPABASE_SECRET_KEY = 'service-role-test-key';
  respond = () => ({ status: 500, body: { message: 'unexpected request' } });
});

/** Answers the `orders` lookup with a single delivery, and nothing else. */
function deliveryLookup(order: unknown): void {
  respond = (request) =>
    request.table === 'orders' && request.method === 'GET'
      ? { status: 200, body: order }
      : { status: 500, body: { message: `unexpected ${request.method} ${request.table}` } };
}

function positionInput(overrides: Record<string, unknown> = {}) {
  return {
    orderId: 'ord-1',
    code: runCode('ord-1'),
    latitude: 8.484,
    longitude: -13.234,
    ...overrides,
  };
}

test('without Supabase the module reports itself unavailable and never calls the API', async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;

  await assert.rejects(() => recordRiderPosition(positionInput()), /not configured/);
  assert.equal(await getLatestRiderPosition('ord-1'), null);
  assert.deepEqual(await getRiderPositionHistory('ord-1'), []);
  assert.equal(await clearRiderPositionHistory('ord-1'), false);
  assert.equal(await storeRiderPosition('ord-1', 8.484, -13.234, null), null);
  assert.equal(requests.length, 0);
});

test('a bad order id or coordinate is rejected before the delivery is loaded', async () => {
  await assert.rejects(
    () => recordRiderPosition(positionInput({ orderId: '   ' })),
    /Order ID is required/,
  );
  await assert.rejects(
    () => recordRiderPosition(positionInput({ latitude: 91 })),
    /valid latitude/,
  );
  await assert.rejects(
    () => recordRiderPosition(positionInput({ latitude: 'north' })),
    /valid latitude/,
  );
  await assert.rejects(
    () => recordRiderPosition(positionInput({ longitude: -181 })),
    /valid longitude/,
  );
  await assert.rejects(
    () => recordRiderPosition(positionInput({ longitude: undefined })),
    /valid longitude/,
  );

  assert.equal(requests.length, 0);
});

test('a delivery that does not exist cannot receive a position', async () => {
  deliveryLookup(null);
  await assert.rejects(() => recordRiderPosition(positionInput()), /link does not work/);
});

test('only the code of this delivery may post its position', async () => {
  deliveryLookup({ order_status: 'in_transit', delivery_key_hash: null });
  for (const code of [runCode('ord-2'), '000000', '', undefined, Number(runCode('ord-1'))]) {
    await assert.rejects(() => recordRiderPosition(positionInput({ code })), /link does not work/);
  }
  // A code of the wrong shape is a slip and reads nothing. A six-digit guess is counted against
  // the order in the database, so guesses add up across every server instance.
  assert.deepEqual(
    requests.map((request) => `${request.method} ${request.table}`),
    ['GET orders', 'POST note_rider_code_miss', 'GET orders', 'POST note_rider_code_miss'],
  );
});

test('a closed delivery rejects new positions', async () => {
  for (const status of ['delivered', 'completed', 'cancelled', 'refunded']) {
    deliveryLookup({ order_status: status, delivery_key_hash: null });
    await assert.rejects(
      () => recordRiderPosition(positionInput()),
      /already closed/,
      `${status} should be closed to tracking`,
    );
  }
});

test('the rider with the link stores a fix, with a nonsense accuracy clamped', async () => {
  respond = (request) => {
    if (request.table === 'orders') {
      return {
        status: 200,
        body: { order_status: 'in_transit', delivery_key_hash: null },
      };
    }
    if (request.table === 'rider_locations' && request.method === 'POST') {
      return {
        status: 201,
        body: {
          id: 'loc-1',
          order_id: 'ord-1',
          latitude: 8.484,
          longitude: -13.234,
          accuracy: 100000,
          timestamp: '2026-12-08T10:00:00.000Z',
        },
      };
    }
    return { status: 500, body: { message: `unexpected ${request.method} ${request.table}` } };
  };

  const stored = await recordRiderPosition(
    positionInput({ latitude: '8.484', longitude: '-13.234', accuracy: '250000' }),
  );
  assert.equal(stored.id, 'loc-1');

  await recordRiderPosition(positionInput({ accuracy: -5 }));

  const inserts = requests.filter((request) => request.table === 'rider_locations');
  assert.deepEqual(inserts[0].body, {
    order_id: 'ord-1',
    latitude: 8.484,
    longitude: -13.234,
    accuracy: 100000,
  });
  // A nonsense accuracy is stored as unknown rather than trusted.
  assert.equal(inserts[1].body.accuracy, null);
  assert.equal(inserts[1].body.order_id, 'ord-1');
});

test('a failed insert surfaces as a position that could not be stored', async () => {
  respond = (request) => {
    if (request.table === 'orders') {
      return { status: 200, body: { order_status: 'in_transit', delivery_key_hash: null } };
    }
    return { status: 500, body: { message: 'insert failed' } };
  };

  await assert.rejects(() => recordRiderPosition(positionInput()), /Could not store rider position/);
});

test('the latest fix and the trail are read from rider_locations', async () => {
  const latest = {
    id: 'loc-2',
    order_id: 'ord-1',
    latitude: 8.49,
    longitude: -13.22,
    accuracy: 8,
    timestamp: '2026-12-08T10:01:00.000Z',
  };
  const trail = [
    latest,
    { ...latest, id: 'loc-1', timestamp: '2026-12-08T10:00:00.000Z' },
  ];

  respond = (request) => {
    if (request.table === 'rider_locations' && request.method === 'GET') {
      return { status: 200, body: request.query.get('limit') === '1' ? latest : trail };
    }
    return { status: 500, body: { message: `unexpected ${request.method} ${request.table}` } };
  };

  assert.deepEqual(await getLatestRiderPosition('ord-1'), latest);
  assert.deepEqual(
    (await getRiderPositionHistory('ord-1', 2)).map((position) => position.id),
    ['loc-2', 'loc-1'],
  );

  assert.equal(requests[0].query.get('order_id'), 'eq.ord-1');
  assert.equal(requests[0].query.get('limit'), '1');
  assert.equal(requests[1].query.get('order_id'), 'eq.ord-1');
  assert.equal(requests[1].query.get('limit'), '2');
});

test('a database error while reading leaves the caller with an empty map', async () => {
  respond = () => ({ status: 500, body: { message: 'boom' } });
  assert.equal(await getLatestRiderPosition('ord-1'), null);
  assert.deepEqual(await getRiderPositionHistory('ord-1'), []);
});

test('clearing removes every stored fix for one order only', async () => {
  respond = () => ({ status: 204 });

  assert.equal(await clearRiderPositionHistory('ord-1'), true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'DELETE');
  assert.equal(requests[0].table, 'rider_locations');
  assert.equal(requests[0].query.get('order_id'), 'eq.ord-1');
});

test('a failed clear is reported as false so the caller can retry', async () => {
  respond = () => ({ status: 500, body: { message: 'delete failed' } });
  assert.equal(await clearRiderPositionHistory('ord-1'), false);
});

test('a page already showing the trail downloads only what came after', async () => {
  respond = () => ({ body: [] });
  requests.length = 0;
  await getRiderPositionHistory('ORD-1', 120, '2027-01-01T10:00:00+00:00');
  assert.equal(requests[0].query.get('timestamp'), 'gt.2027-01-01T10:00:00+00:00');
  await getRiderPositionHistory('ORD-1', 120);
  assert.equal(requests[1].query.get('timestamp'), null);
});
