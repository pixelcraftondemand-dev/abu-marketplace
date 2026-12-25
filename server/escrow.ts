import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * The characters a delivery key is made of: capital letters and digits, without the ones that
 * are easy to misread when a buyer reads the key out at the door (0 and O, 1, I and L).
 */
export const DELIVERY_KEY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Every key issued from now on has six characters. */
export const DELIVERY_KEY_LENGTH = 6;

/** Keys issued before the change to six characters had five. They still work until used. */
export const LEGACY_DELIVERY_KEY_LENGTH = 5;

/**
 * A six-character key's salt starts with this mark, so the server knows how long the key is
 * without keeping any readable copy of it. A salt without the mark belongs to a five-character key.
 */
const SIX_CHARACTER_SALT_MARK = 'k6.';

/**
 * Generate a delivery key using a cryptographically secure random generator.
 * 31 possible characters in each of 6 places gives about 887 million keys.
 */
export function generateDeliveryKey(length: number = DELIVERY_KEY_LENGTH): string {
  let key = '';
  for (let i = 0; i < length; i++) {
    key += DELIVERY_KEY_ALPHABET[randomInt(DELIVERY_KEY_ALPHABET.length)];
  }
  return key;
}

/**
 * Hash a delivery key with a per-order salt using SHA-256.
 */
export function hashDeliveryKey(key: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${key}`).digest('hex');
}

/**
 * Generate a per-order salt for delivery key hashing. New salts carry the six-character mark.
 */
export function generateSalt(): string {
  return `${SIX_CHARACTER_SALT_MARK}${randomBytes(16).toString('hex')}`;
}

/** How many characters the key that belongs to this salt has. */
export function deliveryKeyLength(salt: string | null | undefined): number {
  return String(salt || '').startsWith(SIX_CHARACTER_SALT_MARK) ? DELIVERY_KEY_LENGTH : LEGACY_DELIVERY_KEY_LENGTH;
}

/** Capitals, no spaces or dashes: how a typed key is compared. */
export function normaliseDeliveryKey(raw: unknown): string {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Verify a delivery key against the stored hash. A key of the wrong length for this order
 * never matches. The comparison takes the same time whether or not the key is right.
 */
export function verifyDeliveryKey(key: string, salt: string, storedHash: string): boolean {
  const candidate = normaliseDeliveryKey(key);
  if (candidate.length !== deliveryKeyLength(salt)) return false;
  const computed = Buffer.from(hashDeliveryKey(candidate, salt), 'hex');
  const stored = Buffer.from(String(storedHash || ''), 'hex');
  return computed.length === stored.length && timingSafeEqual(computed, stored);
}

/**
 * Recovers the raw key from the buyer's payment notification and returns it only when it
 * matches the order's stored hash. The key is never persisted outside that message.
 */
export function findDeliveryKeyInText(text: string, salt: string, storedHash: string): string | null {
  const match = /delivery key is:\s*([A-HJ-NP-Z2-9]{5,6})\b/i.exec(text || '');
  if (!match) return null;
  const candidate = match[1].toUpperCase();
  return verifyDeliveryKey(candidate, salt, storedHash) ? candidate : null;
}

/**
 * Delivery key configuration
 */
export const DELIVERY_KEY_CONFIG = {
  maxAttempts: 5,
  lockoutDurationMs: 15 * 60 * 1000, // 15 minutes
};

/**
 * Applies one wrong-key attempt and says whether it triggers the temporary lockout.
 * Keeping this pure means the 5-attempt rule can be tested without a database.
 * After a lockout ends, each further wrong key locks it again at once.
 */
export function nextDeliveryKeyAttempt(
  currentAttempts: number,
  now = Date.now(),
): { attempts: number; remaining: number; lockedUntil: string | null } {
  const attempts = Math.max(0, currentAttempts) + 1;
  const locked = attempts >= DELIVERY_KEY_CONFIG.maxAttempts;
  return {
    attempts,
    remaining: Math.max(0, DELIVERY_KEY_CONFIG.maxAttempts - attempts),
    lockedUntil: locked ? new Date(now + DELIVERY_KEY_CONFIG.lockoutDurationMs).toISOString() : null,
  };
}
