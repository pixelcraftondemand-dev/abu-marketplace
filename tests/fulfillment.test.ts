import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTrackingTimeline,
  checkMerchantAdvance,
  checkStoreDeletion,
  estimateDeliveryWindow,
  nextMerchantAction,
  normalizeStatus,
  transitHours,
} from '../server/fulfillment.ts';

test('a parcel moves one stage at a time', () => {
  assert.deepEqual(checkMerchantAdvance('placed', 'packed'), { allowed: true, changed: true });
  // Dispatch before packing would show "with courier" for goods nobody packed.
  const skipped = checkMerchantAdvance('placed', 'dispatched');
  assert.equal(skipped.allowed, false);
  assert.match(skipped.error || '', /packed/);
  assert.equal(checkMerchantAdvance('packed', 'dispatched').allowed, true);
  assert.equal(checkMerchantAdvance('dispatched', 'delivered').allowed, true);
  assert.equal(checkMerchantAdvance('packed', 'delivered').allowed, false);
});

test('a repeated stage is an idempotent no-op, not a duplicate event', () => {
  assert.deepEqual(checkMerchantAdvance('packed', 'packed'), { allowed: true, changed: false });
  assert.deepEqual(checkMerchantAdvance('delivered', 'delivered'), { allowed: true, changed: false });
});

test('a parcel never moves backwards or out of a cancelled order', () => {
  const backwards = checkMerchantAdvance('dispatched', 'packed');
  assert.equal(backwards.allowed, false);
  assert.match(backwards.error || '', /already handed to courier/i);

  const cancelled = checkMerchantAdvance('cancelled', 'packed');
  assert.equal(cancelled.allowed, false);
  assert.match(cancelled.error || '', /cancelled/i);

  const bogus = checkMerchantAdvance('placed', 'teleported');
  assert.equal(bogus.allowed, false);
});

test('the dashboard is offered exactly the next action', () => {
  assert.equal(nextMerchantAction('placed')?.status, 'packed');
  assert.equal(nextMerchantAction('packed')?.status, 'dispatched');
  assert.equal(nextMerchantAction('dispatched')?.status, 'delivered');
  assert.equal(nextMerchantAction('delivered'), null);
  assert.equal(nextMerchantAction('cancelled'), null);
});

test('transit times from the location table become an hour range', () => {
  assert.deepEqual(transitHours('Same-Day (2–4 hrs)'), { min: 2, max: 4 });
  assert.deepEqual(transitHours('Next-Day (24 hrs)'), { min: 24, max: 24 });
  assert.deepEqual(transitHours('48–72 hrs'), { min: 48, max: 72 });
  assert.deepEqual(transitHours('1-2 days'), { min: 24, max: 48 });
  assert.equal(transitHours('at the driver’s discretion'), null);
  assert.equal(transitHours(null), null);
});

test('the delivery window is counted from dispatch', () => {
  const window = estimateDeliveryWindow('24–48 hrs', '2026-12-01T10:00:00.000Z');
  assert.deepEqual(window, {
    from: '2026-12-02T10:00:00.000Z',
    to: '2026-12-03T10:00:00.000Z',
  });
  assert.equal(estimateDeliveryWindow('24–48 hrs', null), null);
  assert.equal(estimateDeliveryWindow('sometime next week', '2026-12-01T10:00:00.000Z'), null);
});

test('the timeline is chronological and starts with placement', () => {
  const timeline = buildTrackingTimeline({
    placedAt: '2026-12-01T08:00:00.000Z',
    status: 'dispatched',
    events: [
      { status: 'dispatched', at: '2026-12-01T12:30:00.000Z', actorRole: 'merchant', message: 'Handed to Musa (076 123 456)' },
      { status: 'packed', at: '2026-12-01T10:00:00.000Z', actorRole: 'merchant', message: 'Packed and ready for the courier' },
    ],
    dispatchedAt: '2026-12-01T12:30:00.000Z',
    transitTime: 'Same-Day (2–4 hrs)',
  });

  assert.equal(timeline.status, 'dispatched');
  assert.deepEqual(
    timeline.milestones.map((milestone) => milestone.status),
    ['placed', 'packed', 'dispatched'],
  );
  assert.deepEqual(timeline.completed, ['placed', 'packed', 'dispatched']);
  assert.equal(timeline.milestones[1].message, 'Packed and ready for the courier');
  assert.equal(timeline.milestones[2].message, 'Handed to Musa (076 123 456)');
  assert.equal(timeline.next?.status, 'delivered');
  assert.deepEqual(timeline.eta, {
    from: '2026-12-01T14:30:00.000Z',
    to: '2026-12-01T16:30:00.000Z',
  });
  assert.equal(timeline.updatedAt, '2026-12-01T12:30:00.000Z');
});

test('a repeated milestone collapses to its earliest occurrence', () => {
  const timeline = buildTrackingTimeline({
    placedAt: '2026-12-01T08:00:00.000Z',
    status: 'packed',
    events: [
      { status: 'packed', at: '2026-12-01T10:00:00.000Z' },
      { status: 'packed', at: '2026-12-01T11:00:00.000Z' },
    ],
  });
  assert.equal(timeline.milestones.filter((milestone) => milestone.status === 'packed').length, 1);
  assert.equal(timeline.milestones.find((milestone) => milestone.status === 'packed')?.at, '2026-12-01T10:00:00.000Z');
});

test('a dispatch known only from dispatched_at still appears', () => {
  const timeline = buildTrackingTimeline({
    placedAt: '2026-12-01T08:00:00.000Z',
    status: 'dispatched',
    events: [],
    dispatchedAt: '2026-12-01T12:00:00.000Z',
  });
  assert.deepEqual(
    timeline.milestones.map((milestone) => milestone.status),
    ['placed', 'dispatched'],
  );
});

test('an order whose status has no event still shows that milestone', () => {
  const timeline = buildTrackingTimeline({
    placedAt: '2026-12-01T08:00:00.000Z',
    status: 'delivered',
    events: [],
  });
  const delivered = timeline.milestones.find((milestone) => milestone.status === 'delivered');
  assert.ok(delivered);
  assert.equal(delivered?.at, null);
  assert.equal(timeline.eta, null);
  assert.equal(timeline.next, null);
});

test('the order lifecycle vocabulary maps onto the tracking stages', () => {
  // The buyer's tracker is fed order_status, not the per-store fulfilment status.
  assert.equal(normalizeStatus('in_transit'), 'dispatched');
  assert.equal(normalizeStatus('handed_to_rider'), 'dispatched');
  assert.equal(normalizeStatus('confirmed'), 'placed');
  assert.equal(normalizeStatus('completed'), 'delivered');
  // A report says nothing about where the parcel is; the caller reads that from the lines.
  assert.equal(normalizeStatus('disputed'), 'placed');
  assert.equal(normalizeStatus('refunded'), 'cancelled');
  assert.equal(normalizeStatus('teleported'), 'placed');

  const timeline = buildTrackingTimeline({
    placedAt: '2026-12-01T08:00:00.000Z',
    status: 'in_transit',
    events: [{ status: 'packed', at: '2026-12-01T09:00:00.000Z' }],
  });
  assert.equal(timeline.status, 'dispatched');
  assert.deepEqual(timeline.completed, ['placed', 'packed', 'dispatched']);
  assert.equal(timeline.next?.status, 'delivered');
});

test('a failed delivery attempt is an exception, not a completed stage', () => {
  const timeline = buildTrackingTimeline({
    placedAt: '2026-12-01T08:00:00.000Z',
    status: 'in_transit',
    events: [
      { status: 'packed', at: '2026-12-01T09:00:00.000Z' },
      { status: 'dispatched', at: '2026-12-01T10:00:00.000Z', message: 'Handed to Musa' },
      { status: 'failed', at: '2026-12-01T14:00:00.000Z', message: "Buyer's phone was unreachable" },
    ],
  });

  assert.deepEqual(
    timeline.milestones.map((milestone) => milestone.status),
    ['placed', 'packed', 'dispatched', 'failed'],
  );
  assert.equal(
    timeline.milestones.find((milestone) => milestone.status === 'failed')?.message,
    "Buyer's phone was unreachable",
  );
  // The parcel is still on its way, so the next real action remains delivery.
  assert.equal(timeline.status, 'dispatched');
  assert.deepEqual(timeline.completed, ['placed', 'packed', 'dispatched']);
  assert.equal(timeline.next?.status, 'delivered');
});

test('a store cannot be deleted while an order is still in flight', () => {
  const blocked = checkStoreDeletion({ storeName: 'Kissy Electronics', confirmation: 'Kissy Electronics', openOrders: 2 });
  assert.equal(blocked.allowed, false);
  assert.match(blocked.error || '', /2 orders/);

  const one = checkStoreDeletion({ storeName: 'Kissy Electronics', confirmation: 'Kissy Electronics', openOrders: 1 });
  assert.match(one.error || '', /1 order/);
});

test('deleting a store needs the exact store name typed', () => {
  const wrong = checkStoreDeletion({ storeName: 'Kissy Electronics', confirmation: 'kissy', openOrders: 0 });
  assert.equal(wrong.allowed, false);
  assert.match(wrong.error || '', /Type "Kissy Electronics"/);

  const blank = checkStoreDeletion({ storeName: 'Kissy Electronics', confirmation: '   ', openOrders: 0 });
  assert.equal(blank.allowed, false);

  const right = checkStoreDeletion({ storeName: 'Kissy Electronics', confirmation: '  kissy electronics ', openOrders: 0 });
  assert.deepEqual(right, { allowed: true });
});

test('a store with money still in its wallet cannot be deleted', () => {
  const store = { storeName: 'Kissy Electronics', confirmation: 'Kissy Electronics', openOrders: 0 };
  const blocked = checkStoreDeletion({ ...store, walletSLE: 0.5 });
  assert.equal(blocked.allowed, false);
  assert.match(blocked.error || '', /Take it all out first/);
  assert.deepEqual(checkStoreDeletion({ ...store, walletSLE: 0 }), { allowed: true });
});
