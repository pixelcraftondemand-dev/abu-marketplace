import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  AUTO_RELEASE_AFTER_MS,
  AnbarrEscrowProvider,
  autoReleaseDecision,
  anbarrHoldId,
  cancellationDecision,
  checkoutIdFromHold,
} from '../server/dealGuard.ts';
import { MockEscrowProvider, RoutingEscrowProvider } from '../server/escrow.ts';
import type { AnbarrClient } from '../server/anbarrPay.ts';

const base = {
  orderStatus: 'placed',
  itemStatuses: ['placed', 'placed'],
  paymentMethod: 'orange',
  paymentStatus: 'paid',
  escrowStatus: 'held',
  escrowHoldId: anbarrHoldId('chk_1'),
};

test('a buyer may cancel, with a refund, until a seller starts on the order', () => {
  assert.deepEqual(cancellationDecision(base), { allowed: true, refund: true, closePayment: false });
  assert.deepEqual(
    cancellationDecision({ ...base, paymentMethod: 'cash', paymentStatus: 'pending_delivery_inspection', escrowStatus: null, escrowHoldId: null }),
    { allowed: true, refund: false, closePayment: false },
  );
  assert.deepEqual(
    cancellationDecision({ ...base, paymentStatus: 'awaiting_payment', escrowStatus: null, escrowHoldId: null }),
    { allowed: true, refund: false, closePayment: true },
  );
});

test('once goods are processed the buyer cannot just cancel', () => {
  const packed = cancellationDecision({ ...base, itemStatuses: ['placed', 'packed'] });
  assert.equal(packed.allowed, false);
  assert.equal(!packed.allowed && packed.code, 'ALREADY_PROCESSED');
  assert.match(!packed.allowed ? packed.reason : '', /report it/);
  for (const orderStatus of ['packed', 'handed_to_rider', 'in_transit']) {
    const decision = cancellationDecision({ ...base, orderStatus });
    assert.equal(!decision.allowed && decision.code, 'ALREADY_PROCESSED', orderStatus);
  }
  assert.equal((cancellationDecision({ ...base, itemStatuses: ['dispatched'] }) as { code: string }).code, 'ALREADY_PROCESSED');
  assert.equal((cancellationDecision({ ...base, orderStatus: 'delivered' }) as { code: string }).code, 'ALREADY_DELIVERED');
  assert.equal((cancellationDecision({ ...base, orderStatus: 'disputed' }) as { code: string }).code, 'IN_DISPUTE');
  assert.equal((cancellationDecision({ ...base, orderStatus: 'cancelled' }) as { code: string }).code, 'ALREADY_CANCELLED');
});

test('money that is moving or not under DealGuard is never refunded by a self-service cancel', () => {
  assert.equal(
    (cancellationDecision({ ...base, paymentStatus: 'processing', escrowStatus: null, escrowHoldId: null }) as { code: string }).code,
    'PAYMENT_IN_FLIGHT',
  );
  assert.equal((cancellationDecision({ ...base, escrowStatus: 'released' }) as { code: string }).code, 'NEEDS_SUPPORT');
  assert.equal((cancellationDecision({ ...base, escrowHoldId: 'hold-ord-1-123' }) as { code: string }).code, 'NEEDS_SUPPORT');
});

function recordingGateway() {
  const calls: string[] = [];
  const gateway = {
    async releaseCheckout(id: string) {
      calls.push(`release ${id}`);
      return { id, status: 'succeeded', escrow_status: 'released' };
    },
    async refundCheckout(id: string, amountMinor?: number) {
      calls.push(`refund ${id} ${amountMinor ?? 'all'}`);
      return { id, status: amountMinor ? 'partially_refunded' : 'refunded', refunded_minor: amountMinor ?? 125050 };
    },
  } as unknown as AnbarrClient;
  return { gateway, calls };
}

test('Anbarr holds release and refund through Anbarr Pay, in minor units', async () => {
  const { gateway, calls } = recordingGateway();
  const provider = new AnbarrEscrowProvider(gateway);
  assert.equal(checkoutIdFromHold(anbarrHoldId('chk_9')), 'chk_9');

  assert.equal((await provider.release(anbarrHoldId('chk_9'))).success, true);
  assert.equal((await provider.refund(anbarrHoldId('chk_9'), 'damaged', 400.5)).success, true);
  assert.equal((await provider.refund(anbarrHoldId('chk_9'), 'cancelled')).success, true);
  assert.deepEqual(calls, ['release chk_9', 'refund chk_9 40050', 'refund chk_9 all']);
  await assert.rejects(provider.hold());
});

test('holds are routed: Anbarr ones to Anbarr Pay, everything else to the mock', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'abu-dealguard-'));
  try {
    const router = new RoutingEscrowProvider(new MockEscrowProvider(join(dir, 'holds.json')));
    await assert.rejects(router.release(anbarrHoldId('chk_1'), 'vendor'), /not configured/);

    const { gateway, calls } = recordingGateway();
    router.useAnbarr(new AnbarrEscrowProvider(gateway));
    await router.release(anbarrHoldId('chk_1'), 'vendor');
    assert.deepEqual(calls, ['release chk_1']);

    const { holdId } = await router.hold('ord-cash', 0, 'buyer-1');
    assert.ok(!holdId.startsWith('anbarr:'));
    await router.release(holdId, 'vendor');
    assert.deepEqual(calls, ['release chk_1'], 'a mock hold never reaches Anbarr Pay');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the sweeper pays the seller only once a delivery is settled and undisputed', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const base = {
    orderStatus: 'delivered',
    escrowStatus: 'held',
    escrowHoldId: anbarrHoldId('chk_1'),
    deliveredAt: new Date(now - 60 * 60 * 1000).toISOString(),
    buyerConfirmed: false,
    hasOpenDispute: false,
  };
  // Fresh, unconfirmed delivery: the buyer can still report a problem.
  assert.equal(autoReleaseDecision(base, now), 'wait');
  // Past the report window with no dispute: release.
  const old = new Date(now - AUTO_RELEASE_AFTER_MS - 1000).toISOString();
  assert.equal(autoReleaseDecision({ ...base, deliveredAt: old }, now), 'release');
  // Buyer confirmed (an earlier release failed): retry straight away.
  assert.equal(autoReleaseDecision({ ...base, buyerConfirmed: true }, now), 'release');
  // An open dispute keeps the money held however old the delivery is.
  assert.equal(autoReleaseDecision({ ...base, deliveredAt: old, hasOpenDispute: true }, now), 'skip');
  // Not delivered, already released, or a mock (cash) hold: nothing to do.
  assert.equal(autoReleaseDecision({ ...base, orderStatus: 'in_transit', deliveredAt: old }, now), 'skip');
  assert.equal(autoReleaseDecision({ ...base, escrowStatus: 'released', deliveredAt: old }, now), 'skip');
  assert.equal(autoReleaseDecision({ ...base, escrowHoldId: 'hold_mock_1', deliveredAt: old }, now), 'skip');
  // A delivered order missing its timestamp waits for support rather than guessing.
  assert.equal(autoReleaseDecision({ ...base, deliveredAt: null }, now), 'wait');
});
