import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fakeDatabase, supabaseExports } from './helpers/fakeDatabase.ts';

/** What closing a buyer's report does with the money, and what support reads before deciding. */

const db = fakeDatabase({
  disputes: [
    { id: 'd-old', order_id: 'ord-gone', opened_by: 'buyer', reason: 'Late', status: 'resolved', created_at: '2026-12-01T00:00:00Z' },
    {
      id: 'd-new', order_id: 'ord-1', opened_by: 'buyer', opened_by_role: 'buyer', reason: 'The pot is broken',
      status: 'open', opened_from: 'delivered', created_at: '2026-12-02T00:00:00Z',
    },
  ],
  orders: [
    {
      id: 'ord-1', tracking_number: 'ABU-SL-ABCD-2345', kind: 'goods', order_status: 'disputed', total_sle: '255.00', refunded_amount: '0',
      destination_id: 'freetown-central', payment_method: 'anbarr', escrow_status: 'held', recipient_name: 'Aminata', phone: '+23276000000',
    },
  ],
  order_items: [
    { order_id: 'ord-1', store_id: 'store-bo', title: 'Clay pot', quantity: 2, unit_price_sle: '120', fulfillment_status: 'delivered' },
    { order_id: 'ord-1', store_id: 'store-bo', title: 'Lid', quantity: 1, unit_price_sle: '0', fulfillment_status: 'cancelled' },
  ],
  store_submissions: [{ created_store_id: 'store-bo', name: 'Bo Pots', phone: '+23277000000', owner_email: 'seller@example.com' }],
});
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });
const { listDisputes, planDisputeClose } = await import('../server/disputes.ts');

const held = { stoodAt: 'delivered', escrowStatus: 'held', held: true, totalSLE: 255, refundedSLE: 0 };
const all = { refundSLE: null, outsideAbu: false };

test('upholding a report gives everything back', () => {
  assert.deepEqual(planDisputeClose('resolve', held, all), {
    nextOrderStatus: 'refunded',
    nextEscrowStatus: 'refunded',
    refundTotalSLE: 255,
    release: false,
  });
});

test('giving part of it back pays the seller the rest', () => {
  assert.deepEqual(planDisputeClose('resolve', held, { ...all, refundSLE: 55.5 }), {
    nextOrderStatus: 'completed',
    nextEscrowStatus: 'released',
    refundTotalSLE: 55.5,
    release: true,
  });
  // A seller had already turned down 100 of it: only what is left can go back.
  const less = { ...held, refundedSLE: 100 };
  assert.equal(planDisputeClose('resolve', less, all).refundTotalSLE, 255);
  assert.equal(planDisputeClose('resolve', less, { ...all, refundSLE: 155 }).nextOrderStatus, 'refunded');
  assert.throws(() => planDisputeClose('resolve', less, { ...all, refundSLE: 156 }), /more than the 155 still held/);
  assert.throws(() => planDisputeClose('resolve', less, { ...all, refundSLE: 0 }), /how much/);
});

test('closing without a refund pays the seller only for a parcel that arrived', () => {
  assert.deepEqual(planDisputeClose('dismiss', held, all), {
    nextOrderStatus: 'completed',
    nextEscrowStatus: 'released',
    refundTotalSLE: null,
    release: true,
  });
  assert.deepEqual(planDisputeClose('dismiss', { ...held, stoodAt: 'in_transit' }, all), {
    nextOrderStatus: 'in_transit',
    nextEscrowStatus: null,
    refundTotalSLE: null,
    release: false,
  });
});

test('an order paid in cash only changes its status: ABU never had the money', () => {
  const cash = { ...held, escrowStatus: null, held: false };
  assert.deepEqual(planDisputeClose('resolve', cash, all), {
    nextOrderStatus: 'refunded',
    nextEscrowStatus: null,
    refundTotalSLE: null,
    release: false,
  });
  assert.equal(planDisputeClose('dismiss', cash, all).nextOrderStatus, 'completed');
});

test('a decision the money no longer allows is refused in words', () => {
  const paidOut = { ...held, escrowStatus: 'released', held: false };
  assert.throws(() => planDisputeClose('resolve', paidOut, all), /already been paid/);
  assert.equal(planDisputeClose('resolve', paidOut, { ...all, outsideAbu: true }).nextOrderStatus, 'refunded');
  assert.throws(() => planDisputeClose('dismiss', { ...held, escrowStatus: 'refunded', held: false }, all), /already been refunded/);
  // Money DealGuard holds can only be settled here, or it would stay held for ever.
  assert.throws(() => planDisputeClose('resolve', held, { ...all, outsideAbu: true }), /still holding this payment/);
});

test('support reads the report with the order, both people and where it stood', async () => {
  const [open, old] = await listDisputes();
  assert.equal(open.id, 'd-new', 'newest first');
  assert.equal('opened_from' in open, false);
  assert.deepEqual(open.order, {
    trackingNumber: 'ABU-SL-ABCD-2345',
    kind: 'goods',
    stoodAt: 'delivered',
    totalSLE: 255,
    refundedSLE: 0,
    currency: 'SLE',
    paymentMethod: 'anbarr',
    held: true,
    buyerName: 'Aminata',
    buyerPhone: '+23276000000',
    items: [
      { title: 'Clay pot', quantity: 2, amountSLE: 240, status: 'delivered' },
      { title: 'Lid', quantity: 1, amountSLE: 0, status: 'cancelled' },
    ],
    sellers: [{ name: 'Bo Pots', phone: '+23277000000', email: 'seller@example.com' }],
  });
  assert.equal(old.order, null, 'a report whose order is gone still shows');
  assert.deepEqual((await listDisputes('open')).map((dispute) => dispute.id), ['d-new']);
});
