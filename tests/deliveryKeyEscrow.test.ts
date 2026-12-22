import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DELIVERY_KEY_CONFIG,
  generateDeliveryKey,
  generateSalt,
  hashDeliveryKey,
  findDeliveryKeyInText,
  nextDeliveryKeyAttempt,
  verifyDeliveryKey,
} from '../server/escrow.ts';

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
  const body = `We received SLE 255 for order ABU-SL-ABCD-2345. Your delivery key is: ${key}. Keep it safe and give it to the rider or seller only when you have your parcel.`;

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
