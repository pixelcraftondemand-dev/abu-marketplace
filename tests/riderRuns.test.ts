import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';
import { readRunKey, runLink } from '../src/lib/riderRuns.ts';

/**
 * A rider opens a delivery with the link they were sent and nothing else. A phone number, a
 * tracking number or the code of another delivery must never show a buyer's name or address.
 */

process.env.SUPABASE_SECRET_KEY = 'test-secret';
const db = fakeDatabase({}, { steps: { advance_order_lines: () => 'in_transit' } });
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });
const { assignRider, isRunCode, listRiderRuns, pickUpRun, requireRun, runCode } = await import('../server/riderRuns.ts');

const A = 'ABU-SL-ABCD-2345';
const B = 'ABU-SL-WXYZ-6789';
const order = (id: string, tracking_number: string, overrides: Row = {}): Row => ({
  id, tracking_number, kind: 'goods', order_status: 'packed', recipient_name: 'Aminata', phone: '+23276000000', destination_id: 'freetown-central',
  street_address: '4 Wilkinson Road', landmark: 'By the mosque', payment_method: 'cash', total_sle: '215', delivery_key_hash: null,
  created_at: '2026-12-20T10:00:00Z', ...overrides,
});

beforeEach(() => {
  db.calls.length = 0;
  db.tables.orders = [order('a', A), order('b', B, { payment_method: 'anbarr', delivery_key_hash: 'x', order_status: 'in_transit' })];
  db.tables.order_items = [
    { order_id: 'a', store_id: 'store-a', title: 'Clay pot', quantity: 2, fulfillment_status: 'packed' },
    { order_id: 'a', store_id: 'store-a', title: 'Lid', quantity: 1, fulfillment_status: 'cancelled' },
    { order_id: 'b', store_id: 'store-a', title: 'Lamp', quantity: 1, fulfillment_status: 'dispatched' },
  ];
  db.tables.store_submissions = [
    {
      id: '0000', kind: 'store', status: 'approved', owner_id: 'seller', name: 'Bo Pots', phone: '+23277000000', created_store_id: 'store-a',
      location_hub: 'Lumley', street_address: '2 Beach Road',
    },
  ];
});

test('each delivery has its own six digits, worked out from a secret', () => {
  assert.match(runCode('a'), /^\d{6}$/);
  assert.equal(runCode('a'), runCode('a'));
  assert.notEqual(runCode('a'), runCode('b'));
  assert.equal(isRunCode('a', runCode('a')), true);
  for (const wrong of [runCode('b'), '', null, undefined, Number(runCode('a')), `${runCode('a')} `]) assert.equal(isRunCode('a', wrong), false);
  const before = runCode('a');
  process.env.SUPABASE_SECRET_KEY = 'another-secret';
  assert.notEqual(runCode('a'), before, 'nobody can work it out from the order alone');
  process.env.SUPABASE_SECRET_KEY = 'test-secret';
});

test('the link opens its own delivery, with what the rider needs', async () => {
  const runs = await listRiderRuns([{ order: A.toLowerCase(), code: runCode('a') }]);
  assert.equal(runs.length, 1);
  assert.deepEqual(
    [runs[0].recipientName, runs[0].streetAddress, runs[0].itemsSummary, runs[0].quantity, runs[0].collectSLE, runs[0].needsKey],
    ['Aminata', '4 Wilkinson Road', '2 × Clay pot', 2, 215, false],
  );
  assert.deepEqual(runs[0].sellers, [{ name: 'Bo Pots', phone: '+23277000000', place: '2 Beach Road, Lumley' }]);
  const [paid] = await listRiderRuns([{ order: B, code: runCode('b') }]);
  assert.deepEqual([paid.collectSLE, paid.needsKey], [null, true], 'nothing to collect, and the key closes it');
});

test('no code, a wrong code or many tries open nothing', async () => {
  assert.deepEqual(await listRiderRuns([{ order: A }, { order: B, code: runCode('a') }]), []);
  assert.deepEqual(await listRiderRuns('all of them'), []);
  // Only the last code given for an order counts, so one request is one try.
  const guesses = [{ order: A, code: runCode('a') }, ...Array.from({ length: 20 }, (_, i) => ({ order: A, code: String(100000 + i) }))];
  assert.deepEqual(await listRiderRuns(guesses), []);
});

test('a finished delivery no longer shows where the buyer lives', async () => {
  db.tables.orders[0].order_status = 'delivered';
  const [run] = await listRiderRuns([{ order: A, code: runCode('a') }]);
  assert.deepEqual([run.phone, run.streetAddress, run.landmark], ['', '', '']);
});

test('picking up needs the code and a packed parcel, and happens once', async () => {
  await assert.rejects(pickUpRun('a', runCode('b')), /link does not work/);
  await assert.rejects(requireRun('gone', runCode('gone')), /link does not work/);
  assert.equal(await pickUpRun('a', runCode('a')), true);
  assert.equal(db.calls[0].args.p_to, 'dispatched');
  assert.equal(await pickUpRun('b', runCode('b')), false, 'the seller had already sent it');
  db.tables.orders[0].order_status = 'placed';
  await assert.rejects(pickUpRun('a', runCode('a')), /not packed/);
  assert.equal(db.calls.length, 1);
});

test('staff can name a rider only while the order is open', async () => {
  await assignRider('a', { name: 'Musa', phone: '076123456' });
  assert.equal(db.tables.orders[0].rider_name, 'Musa');
  db.tables.orders[0].order_status = 'cancelled';
  await assert.rejects(assignRider('a', { name: 'Ali', phone: '077000000' }), /already closed/);
  assert.equal(db.tables.orders[0].rider_name, 'Musa');
});

test('the link carries the tracking number and code, and only a whole one is read', () => {
  const link = new URL(runLink({ order: A, code: '012345' }));
  assert.deepEqual(readRunKey(link.searchParams.get('run')), { order: A, code: '012345' });
  for (const broken of [null, '', A, `${A}.12345`, `${A}.abcdef`, 'somebody.123456']) assert.equal(readRunKey(broken), null);
});
