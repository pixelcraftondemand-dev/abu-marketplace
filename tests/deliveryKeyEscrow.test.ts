import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DELIVERY_KEY_CONFIG,
  DELIVERY_KEY_LENGTH,
  deliveryKeyLength,
  generateDeliveryKey,
  generateSalt,
  hashDeliveryKey,
  findDeliveryKeyInText,
  nextDeliveryKeyAttempt,
  normaliseDeliveryKey,
  verifyDeliveryKey,
} from '../server/escrow.ts';

test('delivery keys are six uppercase characters without look-alike symbols', () => {
  const allowed = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
  assert.equal(DELIVERY_KEY_LENGTH, 6);
  const seen = new Set<string>();
  for (let index = 0; index < 500; index += 1) {
    const key = generateDeliveryKey();
    assert.match(key, allowed);
    assert.equal(/[0O1IL]/.test(key), false, `${key} contains an excluded character`);
    seen.add(key);
  }
  assert.ok(seen.size > 490, 'keys do not repeat in a small sample');
});

test('a new salt marks a six-character key; an old salt means five', () => {
  assert.equal(deliveryKeyLength(generateSalt()), 6);
  assert.equal(deliveryKeyLength('0f1e2d3c4b5a69788796a5b4c3d2e1f0'), 5, 'salts from before the change');
  assert.equal(deliveryKeyLength(null), 5);
});

test('a key verifies only against its own salt and hash', () => {
  const key = generateDeliveryKey();
  const salt = generateSalt();
  const hash = hashDeliveryKey(key, salt);

  assert.equal(verifyDeliveryKey(key, salt, hash), true);
  // People type keys in lower case, or with a space in the middle; verification normalises them.
  assert.equal(verifyDeliveryKey(key.toLowerCase(), salt, hash), true);
  assert.equal(verifyDeliveryKey(`${key.slice(0, 3)} ${key.slice(3)}`, salt, hash), true);
  const wrongKey = key === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ';
  assert.equal(verifyDeliveryKey(wrongKey, salt, hash), false);
  assert.equal(verifyDeliveryKey(key, generateSalt(), hash), false);
  assert.equal(verifyDeliveryKey(key.slice(0, 5), salt, hash), false, 'five characters of a six-character key');
  assert.equal(verifyDeliveryKey(key, salt, 'not-a-hash'), false);
});

test('a five-character key issued before the change still works', () => {
  const key = generateDeliveryKey(5);
  const oldSalt = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';
  const hash = hashDeliveryKey(key, oldSalt);
  assert.equal(verifyDeliveryKey(key, oldSalt, hash), true);
  assert.equal(verifyDeliveryKey(`${key}A`, oldSalt, hash), false);
  const body = `We received SLE 255 for order ABU-SL-ABCD-2345. Your delivery key is: ${key}. Keep it safe.`;
  assert.equal(findDeliveryKeyInText(body, oldSalt, hash), key);
});

test('typed keys are normalised to capitals with nothing between the characters', () => {
  assert.equal(normaliseDeliveryKey(' ab3-k7q '), 'AB3K7Q');
  assert.equal(normaliseDeliveryKey(undefined), '');
});

test('the key is recovered from the buyer notification only when it matches the hash', () => {
  const key = generateDeliveryKey();
  const salt = generateSalt();
  const hash = hashDeliveryKey(key, salt);
  const body = `We received SLE 255 for order ABU-SL-ABCD-2345. Your delivery key is: ${key}. Keep it safe and give it to the rider or seller only when you have your parcel.`;

  assert.equal(findDeliveryKeyInText(body, salt, hash), key);

  // Text from a different order carries a key that cannot match this order's hash.
  const wrongKey = key === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ';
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

  const afterLockout = nextDeliveryKeyAttempt(5, now);
  assert.ok(afterLockout.lockedUntil, 'each wrong key after a lockout locks it again');
});
