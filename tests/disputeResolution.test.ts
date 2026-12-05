import assert from 'node:assert/strict';
import test from 'node:test';
import { planDisputeClose, type DisputableOrder } from '../server/disputes.ts';

const heldOrder: DisputableOrder = {
  order_status: 'disputed',
  escrow_status: 'held',
  escrow_hold_id: 'hold-1',
};

test('resolving a held order refunds the buyer and closes it as refunded', () => {
  assert.deepEqual(planDisputeClose('resolve', heldOrder), {
    nextOrderStatus: 'refunded',
    nextEscrowStatus: 'refunded',
    moneyMovement: 'refund',
  });
});

test('dismissing a held order pays the vendor and closes it as completed', () => {
  assert.deepEqual(planDisputeClose('dismiss', heldOrder), {
    nextOrderStatus: 'completed',
    nextEscrowStatus: 'released',
    moneyMovement: 'release',
  });
});

test('manual settlement closes the case without touching escrow', () => {
  assert.deepEqual(planDisputeClose('resolve', heldOrder, 'manual'), {
    nextOrderStatus: 'refunded',
    nextEscrowStatus: null,
    moneyMovement: null,
  });
  assert.deepEqual(planDisputeClose('dismiss', heldOrder, 'manual'), {
    nextOrderStatus: 'completed',
    nextEscrowStatus: null,
    moneyMovement: null,
  });
});

test('an order without an escrow hold still moves to the matching final status', () => {
  const cashOrder: DisputableOrder = {
    order_status: 'disputed',
    escrow_status: null,
    escrow_hold_id: null,
  };
  assert.deepEqual(planDisputeClose('resolve', cashOrder), {
    nextOrderStatus: 'refunded',
    nextEscrowStatus: null,
    moneyMovement: null,
  });
  assert.deepEqual(planDisputeClose('dismiss', cashOrder), {
    nextOrderStatus: 'completed',
    nextEscrowStatus: null,
    moneyMovement: null,
  });
});

test('resolving is refused when the funds were already released', () => {
  assert.throws(
    () => planDisputeClose('resolve', { ...heldOrder, escrow_status: 'released' }),
    /already released/,
  );
});

test('dismissing is refused when the funds were already refunded', () => {
  assert.throws(
    () => planDisputeClose('dismiss', { ...heldOrder, escrow_status: 'refunded' }),
    /already refunded/,
  );
});

test('a hold with an unset escrow status is treated as still held', () => {
  assert.deepEqual(
    planDisputeClose('resolve', { ...heldOrder, escrow_status: null }),
    {
      nextOrderStatus: 'refunded',
      nextEscrowStatus: 'refunded',
      moneyMovement: 'refund',
    },
  );
});
