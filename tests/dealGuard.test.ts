import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTO_RELEASE_AFTER_MS,
  anbarrHoldId,
  autoReleaseDecision,
  buyerRefundOpensAt,
  buyerRefundWaitMinutes,
  checkoutIdFromHold,
  isAnbarrHold,
} from '../server/dealGuard.ts';
import { estimateDeliveryWindow } from '../server/fulfillment.ts';

test('a hold names the Anbarr Pay checkout that keeps the money, and nothing else counts as one', () => {
  assert.equal(anbarrHoldId('chk_9'), 'anbarr:chk_9');
  assert.equal(checkoutIdFromHold(anbarrHoldId('chk_9')), 'chk_9');
  assert.equal(isAnbarrHold(anbarrHoldId('chk_9')), true);
  for (const other of [null, undefined, '', 'hold-ord-1-123']) assert.equal(isAnbarrHold(other), false);
  assert.throws(() => checkoutIdFromHold('hold-ord-1-123'), /not an Anbarr Pay hold/);
});

test('the sweep pays the seller once the buyer confirmed, or their three days are over', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const base = {
    orderStatus: 'delivered',
    escrowStatus: 'held',
    escrowHoldId: anbarrHoldId('chk_1'),
    deliveredAt: new Date(now - 60 * 60 * 1000).toISOString(),
    buyerConfirmed: false,
  };
  assert.equal(AUTO_RELEASE_AFTER_MS, 3 * 24 * 60 * 60 * 1000, 'the three days the shop promises');
  // Fresh, unconfirmed delivery: the buyer can still report a problem.
  assert.equal(autoReleaseDecision(base, now), 'wait');
  const old = new Date(now - AUTO_RELEASE_AFTER_MS).toISOString();
  assert.equal(autoReleaseDecision({ ...base, deliveredAt: old }, now), 'release');
  // Buyer confirmed (an earlier release failed): retry straight away.
  assert.equal(autoReleaseDecision({ ...base, buyerConfirmed: true }, now), 'release');
  // A report keeps the money where it is, however old the delivery is.
  assert.equal(autoReleaseDecision({ ...base, orderStatus: 'disputed', deliveredAt: old }, now), 'skip');
  // Not delivered, already paid out, or not DealGuard's: nothing to do.
  assert.equal(autoReleaseDecision({ ...base, orderStatus: 'in_transit', deliveredAt: old, buyerConfirmed: true }, now), 'skip');
  assert.equal(autoReleaseDecision({ ...base, escrowStatus: 'released', deliveredAt: old }, now), 'skip');
  assert.equal(autoReleaseDecision({ ...base, escrowHoldId: 'hold_mock_1', deliveredAt: old }, now), 'skip');
  // A delivered order missing its timestamp waits for support rather than guessing.
  assert.equal(autoReleaseDecision({ ...base, deliveredAt: null }, now), 'wait');
});

test('the wait for a refund is the longest time promised for the place', () => {
  assert.equal(buyerRefundWaitMinutes('Same-Day (2–4 hrs)', {}), 4 * 60);
  assert.equal(buyerRefundWaitMinutes('Next-Day (24 hrs)', {}), 24 * 60);
  assert.equal(buyerRefundWaitMinutes('48–72 hrs', {}), 72 * 60);
  // A promise that is missing or cannot be read waits as long as the longest one.
  for (const unknown of [undefined, null, '', 'Agreed with the seller']) assert.equal(buyerRefundWaitMinutes(unknown, {}), 72 * 60);
  // The setting makes it longer, never shorter, and nonsense is ignored.
  const setting = (value: string) => buyerRefundWaitMinutes('24–48 hrs', { ABU_BUYER_REFUND_AFTER_MINUTES: value });
  assert.equal(setting('5760'), 5760);
  for (const ignored of ['120', '0', '', 'soon', '-5', '1.5']) assert.equal(setting(ignored), 48 * 60, ignored);
  assert.equal(setting('9999999'), 30 * 24 * 60, 'thirty days at most');
});

test('a buyer can refund an undelivered parcel once its promised time is over', () => {
  const held = {
    kind: 'goods', paymentMethod: 'anbarr', orderStatus: 'in_transit', escrowStatus: 'held', escrowHoldId: anbarrHoldId('chk'),
    heldAt: '2026-12-26T10:00:00.000Z', dispatchedAt: null, deliveryKeyUsedAt: null, partDelivered: false,
  };
  assert.equal(buyerRefundOpensAt(held, 120), '2026-12-26T12:00:00.000Z');
  assert.equal(buyerRefundOpensAt({ ...held, orderStatus: 'placed' }, 60), '2026-12-26T11:00:00.000Z');
  // The time starts again when the parcel leaves the seller, exactly as the arrival time on the order page does.
  const dispatchedAt = '2026-12-26T15:30:00.000Z';
  assert.equal(buyerRefundOpensAt({ ...held, dispatchedAt }, 240), '2026-12-26T19:30:00.000Z');
  assert.equal(buyerRefundOpensAt({ ...held, dispatchedAt }, 240), estimateDeliveryWindow('Same-Day (2–4 hrs)', dispatchedAt)?.to);
  assert.equal(buyerRefundOpensAt({ ...held, dispatchedAt: 'not a date' }, 240), '2026-12-26T14:00:00.000Z');
  for (const closed of [
    { paymentMethod: 'cash' },
    { kind: 'service' },
    { escrowStatus: 'released' },
    { escrowHoldId: 'hold-ord-1-123' },
    { orderStatus: 'delivered' },
    { orderStatus: 'disputed' },
    { orderStatus: 'cancelled' },
    { deliveryKeyUsedAt: '2026-12-26T11:00:00.000Z' },
    { partDelivered: true },
    { heldAt: null },
  ]) {
    assert.equal(buyerRefundOpensAt({ ...held, ...closed }, 120), null, JSON.stringify(closed));
  }
});
