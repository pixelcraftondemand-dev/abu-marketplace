import { createHash, randomBytes, randomInt } from 'node:crypto';

/**
 * Generate a 5-character alphanumeric delivery key using a cryptographically secure random generator.
 * Uses uppercase letters and digits, excluding look-alike characters (0, O, 1, I, L).
 */
export function generateDeliveryKey(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // Excludes 0, O, 1, I, L
  const length = 5;
  let key = '';
  for (let i = 0; i < length; i++) {
    key += chars[randomInt(chars.length)];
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
 * Generate a per-order salt for delivery key hashing.
 */
export function generateSalt(): string {
  return randomBytes(16).toString('hex');
}

/**
 * Verify a delivery key against the stored hash.
 */
export function verifyDeliveryKey(key: string, salt: string, storedHash: string): boolean {
  const computedHash = hashDeliveryKey(key.toUpperCase(), salt);
  return computedHash === storedHash;
}

/**
 * Recovers the raw key from the buyer's payment notification and returns it only when it
 * matches the order's stored hash. The key is never persisted outside that message.
 */
export function findDeliveryKeyInText(text: string, salt: string, storedHash: string): string | null {
  const match = /delivery key is:\s*([A-HJ-NP-Z2-9]{5})/i.exec(text || '');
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
