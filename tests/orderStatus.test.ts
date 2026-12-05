import assert from 'node:assert/strict';
import test from 'node:test';
import { canTransitionStatus } from '../server/orderStatus.ts';

const HAPPY_PATH = [
  'pending_payment',
  'paid_in_escrow',
  'confirmed',
  'packed',
  'handed_to_rider',
  'in_transit',
  'delivered',
  'completed',
];

const ACTIVE_STAGES = [
  'pending_payment',
  'paid_in_escrow',
  'confirmed',
  'packed',
  'handed_to_rider',
  'in_transit',
];

test('an order can walk the full delivery path one step at a time', () => {
  for (let index = 0; index < HAPPY_PATH.length - 1; index += 1) {
    assert.equal(
      canTransitionStatus(HAPPY_PATH[index], HAPPY_PATH[index + 1]),
      true,
      `${HAPPY_PATH[index]} -> ${HAPPY_PATH[index + 1]} should be allowed`,
    );
  }
});

test('skipping a stage is rejected', () => {
  const skips: Array<[string, string]> = [
    ['pending_payment', 'confirmed'],
    ['paid_in_escrow', 'packed'],
    ['confirmed', 'handed_to_rider'],
    ['packed', 'in_transit'],
    ['handed_to_rider', 'delivered'],
    ['in_transit', 'completed'],
    ['pending_payment', 'delivered'],
  ];
  for (const [from, to] of skips) {
    assert.equal(canTransitionStatus(from, to), false, `${from} -> ${to} must be rejected`);
  }
});

test('every active stage can be cancelled', () => {
  for (const stage of ACTIVE_STAGES) {
    assert.equal(canTransitionStatus(stage, 'cancelled'), true, `${stage} should be cancellable`);
  }
});

test('a dispute can end in a refund or completion, and terminal states are final', () => {
  assert.equal(canTransitionStatus('delivered', 'disputed'), true);
  assert.equal(canTransitionStatus('disputed', 'refunded'), true);
  assert.equal(canTransitionStatus('disputed', 'completed'), true);
  for (const terminal of ['completed', 'cancelled', 'refunded']) {
    assert.equal(canTransitionStatus(terminal, 'in_transit'), false);
    assert.equal(canTransitionStatus(terminal, 'delivered'), false);
  }
});

test('an unknown status has no allowed next step and cannot be moved backwards', () => {
  assert.equal(canTransitionStatus('mystery', 'packed'), false);
  assert.equal(canTransitionStatus('packed', 'confirmed'), false);
  assert.equal(canTransitionStatus('delivered', 'in_transit'), false);
});
