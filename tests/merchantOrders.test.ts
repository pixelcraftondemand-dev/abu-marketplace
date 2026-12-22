import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { StepRefused, fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';

/** What a seller sees of their orders, and what they may do with one. */

process.env.SUPABASE_SECRET_KEY = 'test-secret';
const db = fakeDatabase(
  {},
  {
    steps: {
      advance_order_lines: ({ p_order_id, p_seller_ids, p_from, p_to }) => {
        const mine = db.tables.order_items.filter((line) => line.order_id === p_order_id && p_seller_ids.includes(line.store_id));
        const moving = mine.filter((line) => line.fulfillment_status === p_from);
        if (!moving.length) throw new StepRefused('ORDER_CHANGED');
        for (const line of moving) line.fulfillment_status = p_to;
        return p_to;
      },
      place_order: ({ p_items }) => {
        if (p_items[0].title === 'Clay pot') return null;
        throw new StepRefused('OUT_OF_STOCK');
      },
    },
  },
);
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });
const { listOrdersForOperations, merchantOrderInbox, merchantSales, paymentGate, recordOrder, updateOrderFulfillment } = await import(
  '../server/merchant.ts'
);
const { runCode } = await import('../server/riderRuns.ts');

const line = (order_id: string, overrides: Row = {}): Row => ({
  id: `line-${order_id}`, order_id, store_id: 'store-a', title: 'Clay pot', quantity: 2, unit_price_sle: '100',
  fulfillment_status: 'placed', created_at: new Date().toISOString(), ...overrides,
});
const order = (id: string, overrides: Row = {}): Row => ({
  id, kind: 'goods', tracking_number: `ABU-SL-${id}`, order_status: 'placed', payment_method: 'cash', payment_status: 'pending_delivery_inspection',
  escrow_status: null, recipient_name: 'Aminata', phone: '+23276000000', destination_id: 'freetown-central', total_sle: 215,
  created_at: '2026-12-20T10:00:00Z', ...overrides,
});
const paid = { payment_method: 'anbarr', payment_status: 'paid', escrow_status: 'held' };

beforeEach(() => {
  db.calls.length = 0;
  db.tables.orders = [];
  db.tables.order_items = [];
  db.tables.order_status_history = [];
});

test('only cash orders and paid ones may be worked on', () => {
  assert.equal(paymentGate(order('a')), null);
  assert.equal(paymentGate(order('a', paid)), null);
  assert.match(paymentGate(order('a', { payment_method: 'anbarr', payment_status: 'awaiting_payment' })) || '', /Do not pack it until it shows as paid/);
});

test('sales count what was really sold: not unpaid, cancelled or turned-down lines', async () => {
  db.tables.orders = [
    order('cash'),
    order('paid', paid),
    order('waiting', { payment_method: 'anbarr', payment_status: 'awaiting_payment' }),
    order('gone', { order_status: 'cancelled' }),
    order('part', paid),
    order('reported', { ...paid, order_status: 'disputed' }),
  ];
  db.tables.order_items = [
    line('cash'), line('paid'), line('waiting'), line('gone', { fulfillment_status: 'cancelled' }),
    line('part', { fulfillment_status: 'cancelled' }), line('reported', { fulfillment_status: 'packed' }),
    line('cash', { id: 'other', store_id: 'store-b' }),
  ];
  const sales = await merchantSales('store-a');
  assert.equal(sales.orderCount, 3, 'cash, paid and the reported one');
  assert.equal(sales.revenueSLE, 600);
  assert.deepEqual(sales.awaitingDispatch.map((entry) => entry.orderId).sort(), ['cash', 'paid'], 'a report waits for support');
  const waiting = sales.recentOrders.find((entry) => entry.orderId === 'waiting')!;
  assert.equal(waiting.awaitingPayment, true, 'it still shows, marked as waiting for its payment');
});

test('the rider link is offered only while there is a parcel to carry', async () => {
  db.tables.orders = [order('a'), order('b'), order('c')];
  db.tables.order_items = [line('a'), line('b', { fulfillment_status: 'packed' }), line('c', { fulfillment_status: 'delivered' })];
  const codes = Object.fromEntries((await merchantOrderInbox('store-a')).map((entry) => [entry.orderId, entry.riderCode]));
  assert.deepEqual(codes, { a: '', b: runCode('b'), c: '' });
});

test('a seller moves only their own lines, one stage at a time', async () => {
  db.tables.orders = [order('a')];
  db.tables.order_items = [line('a'), line('a', { id: 'other', store_id: 'store-b' })];
  await assert.rejects(updateOrderFulfillment('store-c', 'a', 'packed'), /does not contain anything you sold/);
  await assert.rejects(updateOrderFulfillment('store-a', 'a', 'dispatched'), /packed before/);
  assert.equal(db.calls.length, 0);

  assert.deepEqual(await updateOrderFulfillment('store-a', 'a', 'packed'), { status: 'packed', orderStatus: 'packed', changed: true });
  assert.deepEqual(db.tables.order_items.map((row) => row.fulfillment_status), ['packed', 'placed']);
  // A second tap changes nothing and writes nothing.
  assert.equal((await updateOrderFulfillment('store-a', 'a', 'packed')).changed, false);
  assert.equal(db.calls.length, 1);

  await updateOrderFulfillment('store-a', 'a', 'dispatched', { name: 'Musa', phone: '076123456' }, { id: 'seller' });
  assert.equal(db.calls[1].args.p_message, 'Handed to Musa (076123456)');
  assert.equal(db.calls[1].args.p_actor_id, 'seller');
});

test('nothing moves on an unpaid, reported or just-changed order', async () => {
  db.tables.order_items = [line('a')];
  db.tables.orders = [order('a', { payment_method: 'anbarr', payment_status: 'awaiting_payment' })];
  await assert.rejects(updateOrderFulfillment('store-a', 'a', 'packed'), /Do not pack it/);
  db.tables.orders = [order('a', { ...paid, order_status: 'disputed' })];
  await assert.rejects(updateOrderFulfillment('store-a', 'a', 'packed'), /problem was reported/);
  assert.equal(db.calls.length, 0);

  // Another person pressed first: the locked step refuses, and the seller reads why.
  db.tables.orders = [order('a', paid)];
  const real = db.client.rpc;
  db.client.rpc = async () => ({ data: null, error: { message: 'ORDER_CHANGED' } });
  try {
    await assert.rejects(updateOrderFulfillment('store-a', 'a', 'packed'), /has just changed/);
  } finally {
    db.client.rpc = real;
  }
});

test('the operations board says where the money of each order is', async () => {
  db.tables.orders = [
    order('cash'),
    order('waiting', { payment_method: 'anbarr', payment_status: 'awaiting_payment' }),
    order('held', { ...paid, order_status: 'in_transit' }),
    order('done', { ...paid, escrow_status: 'released', order_status: 'completed' }),
    order('back', { ...paid, escrow_status: 'refunded', order_status: 'refunded' }),
    order('job', { kind: 'service' }),
  ];
  const board = Object.fromEntries((await listOrdersForOperations()).map((entry) => [entry.id, entry]));
  assert.deepEqual(Object.fromEntries(Object.entries(board).map(([id, entry]) => [id, entry.payment])), {
    cash: 'cash', waiting: 'waiting', held: 'held', done: 'paid', back: 'refunded',
  });
  assert.equal(board.held.riderCode, runCode('held'));
  assert.equal(board.done.riderCode, '', 'a closed order opens on no phone');
  assert.deepEqual((await listOrdersForOperations('delivered')).map((entry) => entry.id), ['done']);
  assert.deepEqual((await listOrdersForOperations('cancelled')).map((entry) => entry.id), ['back']);
});

test('an order that cannot be stored says whether the item sold out', async () => {
  const wanted = {
    id: 'ord-new', trackingNumber: 'ABU-SL-NEW', recipientName: 'Aminata', phone: '+23276000000', destinationId: 'freetown-central',
    streetAddress: '4 Wilkinson Road', paymentMethod: 'cash', paymentStatus: 'pending_delivery_inspection', orderStatus: 'placed',
    subtotalSLE: 100, deliveryFeeSLE: 15, totalSLE: 115,
  };
  const item = { orderId: 'ord-new', productId: 'p1', storeId: 'store-a', title: 'Clay pot', quantity: 1, unitPriceSLE: 100 };
  await recordOrder(wanted, [item]);
  assert.deepEqual(db.calls[0].args.p_items, [{ product_id: 'p1', store_id: 'store-a', title: 'Clay pot', quantity: 1, unit_price_sle: 100 }]);
  await assert.rejects(recordOrder(wanted, [{ ...item, title: 'Lamp' }]), (error: any) => error.soldOut === 'An item' && !error.isDuplicate);
});
