import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';
import { readRunKey, runLink } from '../src/lib/riderRuns.ts';

/**
 * A rider opens a delivery with the link they were sent and nothing else. A phone number, a
 * tracking number or the code of another delivery must never show a buyer's name or address.
 */

process.env.SUPABASE_SECRET_KEY = 'test-secret';
const LOCK_MS = 15 * 60 * 1000;
// What the note_rider_code_miss migration does, row for row.
const noteMiss = ({ p_order_id, p_max_misses }: Row) => {
  const row = db.tables.orders.find((o) => o.id === p_order_id);
  if (!row || (row.rider_code_locked_until && new Date(row.rider_code_locked_until).getTime() > Date.now())) return null;
  const misses = (row.rider_code_misses || 0) + 1;
  if (misses >= p_max_misses) {
    row.rider_code_misses = 0;
    row.rider_code_locked_until = new Date(Date.now() + LOCK_MS).toISOString();
    return row.rider_code_locked_until;
  }
  row.rider_code_misses = misses;
  return null;
};
const db = fakeDatabase({}, { steps: { advance_order_lines: () => 'in_transit', note_rider_code_miss: noteMiss } });
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });
const { assignRider, isRunCode, isRunLocked, listRiderRuns, pickUpRun, requireRun, runCode, runCodeFits, RIDER_CODE_LIMIT } = await import(
  '../server/riderRuns.ts'
);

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
  assert.equal(db.calls.find((call) => call.step === 'advance_order_lines')?.args.p_to, 'dispatched');
  assert.equal(await pickUpRun('b', runCode('b')), false, 'the seller had already sent it');
  db.tables.orders[0].order_status = 'placed';
  await assert.rejects(pickUpRun('a', runCode('a')), /not packed/);
  assert.equal(db.calls.filter((call) => call.step === 'advance_order_lines').length, 1);
});

/** A wrong code that is not this order's, in the right shape. */
const wrongFor = (id: string, i = 0) => {
  for (let n = i; ; n += 1) {
    const guess = String(100000 + n);
    if (guess !== runCode(id)) return guess;
  }
};

test('wrong codes for one order add up in the database and lock it, whichever server sees them', async () => {
  for (let i = 0; i < RIDER_CODE_LIMIT.maxMisses - 1; i += 1) {
    assert.deepEqual(await listRiderRuns([{ order: A, code: wrongFor('a', i) }]), []);
  }
  assert.equal(db.tables.orders[0].rider_code_misses, RIDER_CODE_LIMIT.maxMisses - 1);
  assert.equal(isRunLocked(db.tables.orders[0].rider_code_locked_until), false);
  await assert.rejects(pickUpRun('a', wrongFor('a', 99)), /link does not work/);
  assert.equal(isRunLocked(db.tables.orders[0].rider_code_locked_until), true, 'the last wrong code locks it');
  // Locked, even the right code opens nothing, so guessing on learns nothing.
  assert.deepEqual(await listRiderRuns([{ order: A, code: runCode('a') }]), []);
  await assert.rejects(requireRun('a', runCode('a')), /Too many wrong codes/);
  assert.equal(await runCodeFits('a', runCode('a')), false);
  // The other order is not touched.
  assert.equal((await listRiderRuns([{ order: B, code: runCode('b') }])).length, 1);
  // Once the time is up, the right code works again.
  db.tables.orders[0].rider_code_locked_until = new Date(Date.now() - 1000).toISOString();
  assert.equal((await listRiderRuns([{ order: A, code: runCode('a') }])).length, 1);
  assert.equal(await runCodeFits('a', runCode('a')), true);
});

test('a right code clears earlier slips, and a code of the wrong shape is not counted', async () => {
  await listRiderRuns([{ order: A, code: wrongFor('a') }]);
  await listRiderRuns([{ order: A, code: wrongFor('a', 1) }]);
  assert.equal(db.tables.orders[0].rider_code_misses, 2);
  assert.equal((await listRiderRuns([{ order: A, code: runCode('a') }])).length, 1);
  assert.equal(db.tables.orders[0].rider_code_misses, 0);
  for (const slip of ['12345', 'abcdef', '', undefined]) {
    await listRiderRuns([{ order: A, code: slip }]);
    assert.equal(await runCodeFits('a', slip), false);
  }
  assert.equal(db.tables.orders[0].rider_code_misses || 0, 0);
  assert.equal(db.calls.filter((call) => call.step === 'note_rider_code_miss').length, 2);
});

test('the lock reads only a time still to come', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  assert.equal(isRunLocked(null, now), false);
  assert.equal(isRunLocked('', now), false);
  assert.equal(isRunLocked('not a date', now), false);
  assert.equal(isRunLocked('2026-12-30T11:59:59Z', now), false);
  assert.equal(isRunLocked('2026-12-30T12:15:00Z', now), true);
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
