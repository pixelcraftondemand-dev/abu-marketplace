import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  DELIVERY_KEY_CONFIG,
  MockEscrowProvider,
  generateDeliveryKey,
  generateSalt,
  hashDeliveryKey,
  findDeliveryKeyInText,
  nextDeliveryKeyAttempt,
  verifyDeliveryKey,
} from '../server/escrow.ts';

const storeDir = mkdtempSync(join(tmpdir(), 'abu-escrow-test-'));
const storeFile = join(storeDir, 'holds.json');

after(() => {
  rmSync(storeDir, { recursive: true, force: true });
});

test('delivery keys are five uppercase characters without look-alike symbols', () => {
  const allowed = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/;
  for (let index = 0; index < 200; index += 1) {
    const key = generateDeliveryKey();
    assert.match(key, allowed);
    assert.equal(/[0O1IL]/.test(key), false, `${key} contains an excluded character`);
  }
});

test('a key verifies only against its own salt and hash', () => {
  const key = generateDeliveryKey();
  const salt = generateSalt();
  const hash = hashDeliveryKey(key, salt);

  assert.equal(verifyDeliveryKey(key, salt, hash), true);
  // People type keys in lower case; verification normalises them.
  assert.equal(verifyDeliveryKey(key.toLowerCase(), salt, hash), true);
  const wrongKey = key === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ';
  assert.equal(verifyDeliveryKey(wrongKey, salt, hash), false);
  assert.equal(verifyDeliveryKey(key, generateSalt(), hash), false);
});

test('the key is recovered from the buyer notification only when it matches the hash', () => {
  const key = generateDeliveryKey();
  const salt = generateSalt();
  const hash = hashDeliveryKey(key, salt);
  const body = `Your payment has been secured. Your delivery key is: ${key}. Keep this safe and share it only with the delivery person.`;

  assert.equal(findDeliveryKeyInText(body, salt, hash), key);

  // Text from a different order carries a key that cannot match this order's hash.
  const wrongKey = key === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ';
  const otherHash = hashDeliveryKey(wrongKey, salt);
  assert.equal(findDeliveryKeyInText(body, salt, otherHash), null);

  assert.equal(findDeliveryKeyInText('Your payment has been secured.', salt, hash), null);
});

test('the first four wrong attempts leave the key usable, the fifth locks it for 15 minutes', () => {
  const now = Date.parse('2026-12-05T12:00:00.000Z');

  const first = nextDeliveryKeyAttempt(0, now);
  assert.deepEqual(first, { attempts: 1, remaining: 4, lockedUntil: null });

  const fourth = nextDeliveryKeyAttempt(3, now);
  assert.deepEqual(fourth, { attempts: 4, remaining: 1, lockedUntil: null });

  const fifth = nextDeliveryKeyAttempt(4, now);
  assert.equal(fifth.attempts, 5);
  assert.equal(fifth.remaining, 0);
  assert.equal(
    fifth.lockedUntil,
    new Date(now + DELIVERY_KEY_CONFIG.lockoutDurationMs).toISOString(),
  );
  assert.equal(DELIVERY_KEY_CONFIG.lockoutDurationMs, 15 * 60 * 1000);
});

test('releasing a hold twice returns the same transaction and never pays twice', async () => {
  const escrow = new MockEscrowProvider(storeFile);
  const { holdId, success } = await escrow.hold('ord-idempotent-1', 15000, 'buyer-1');
  assert.equal(success, true);

  const first = await escrow.release(holdId, 'vendor-1');
  const second = await escrow.release(holdId, 'vendor-1');

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.equal(second.transactionId, first.transactionId);
  assert.equal(first.transactionId, `txn-release-${holdId}`);
});

test('a retried release after a restart still returns the original transaction', async () => {
  const escrow = new MockEscrowProvider(storeFile);
  const { holdId } = await escrow.hold('ord-idempotent-2', 8000, 'buyer-2');
  const first = await escrow.release(holdId, 'vendor-2');

  // A new provider reads the persisted mock store, as a restarted process would.
  const restarted = new MockEscrowProvider(storeFile);
  const retried = await restarted.release(holdId, 'vendor-2');

  assert.equal(retried.transactionId, first.transactionId);
  assert.equal(retried.success, true);
});

test('a refunded hold cannot be released, and a released hold cannot be refunded', async () => {
  const escrow = new MockEscrowProvider(storeFile);

  const refunded = await escrow.hold('ord-refund-1', 5000, 'buyer-3');
  await escrow.refund(refunded.holdId, 'Parcel never arrived');
  await assert.rejects(() => escrow.release(refunded.holdId, 'vendor-3'), /refunded/);

  const released = await escrow.hold('ord-refund-2', 7000, 'buyer-4');
  await escrow.release(released.holdId, 'vendor-4');
  await assert.rejects(() => escrow.refund(released.holdId, 'Too late'), /released/);
});

test('refunding the same hold twice is idempotent', async () => {
  const escrow = new MockEscrowProvider(storeFile);
  const { holdId } = await escrow.hold('ord-refund-3', 9000, 'buyer-5');

  const first = await escrow.refund(holdId, 'Damaged item');
  const second = await escrow.refund(holdId, 'Damaged item');

  assert.equal(second.transactionId, first.transactionId);
  assert.equal(first.transactionId, `txn-refund-${holdId}`);
});
