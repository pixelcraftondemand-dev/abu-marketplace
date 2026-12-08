import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash, randomBytes, randomInt } from 'node:crypto';

/**
 * EscrowProvider interface for holding, releasing, and refunding funds.
 * This abstracts the payment/escrow service (e.g., AnbarPay) so it can be swapped later.
 */
export interface EscrowProvider {
  hold(orderId: string, amount: number, buyerId: string): Promise<{ holdId: string; success: boolean }>;
  release(holdId: string, vendorId: string): Promise<{ transactionId: string; success: boolean }>;
  /** `amount` lets an admin refund part of the hold; omitted means the full hold. */
  refund(holdId: string, reason: string, amount?: number): Promise<{ transactionId: string; success: boolean }>;
}

/**
 * Mock escrow provider for development and testing.
 *
 * The real provider (AnbarPay) records holds server-side, so a hold survives an app
 * restart. This mock only has memory, which made a restart lose every hold and turn a
 * later release into an exception. Holds and their outcome are therefore mirrored into
 * a small JSON file under .local-escrow/ (git-ignored) so the mock behaves like the real
 * thing across restarts. Transaction ids are derived from the hold id, so a repeated
 * release resolves to the same transaction instead of creating a second payout.
 */
const ESCROW_STORE_DIR = '.local-escrow';
const ESCROW_STORE_FILE = `${ESCROW_STORE_DIR}/holds.json`;

type HoldRecord = {
  orderId: string;
  amount: number;
  buyerId: string;
  status: 'held' | 'released' | 'refunded';
  transactionId?: string;
  refundedAmount?: number;
};

export class MockEscrowProvider implements EscrowProvider {
  private holds = new Map<string, HoldRecord>();
  private loaded = false;

  /** Tests pass a temporary store; production uses the git-ignored local file. */
  constructor(private readonly storeFile: string = ESCROW_STORE_FILE) {}

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = readFileSync(this.storeFile, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, HoldRecord>;
      for (const [holdId, record] of Object.entries(parsed)) this.holds.set(holdId, record);
    } catch {
      // No store yet (first run) or unreadable: start empty rather than fail.
    }
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.storeFile), { recursive: true });
      writeFileSync(this.storeFile, JSON.stringify(Object.fromEntries(this.holds)), 'utf8');
    } catch (err) {
      console.error('[escrow] could not persist mock holds:', (err as Error).message);
    }
  }

  async hold(orderId: string, amount: number, buyerId: string): Promise<{ holdId: string; success: boolean }> {
    this.load();
    const holdId = `hold-${orderId}-${Date.now()}`;
    this.holds.set(holdId, { orderId, amount, buyerId, status: 'held' });
    this.save();
    console.info('[escrow] hold created', { holdId, orderId, amount, buyerId });
    return { holdId, success: true };
  }

  async release(holdId: string, vendorId: string): Promise<{ transactionId: string; success: boolean }> {
    this.load();
    const hold = this.holds.get(holdId);
    // Releasing an already-released hold returns the original transaction: a retried
    // request must never pay out twice. An unknown hold (a database row written before
    // a restart, or by another worker) is accepted so delivery confirmation is not
    // wedged; the caller still guards payout on the order's escrow_status.
    if (hold?.status === 'refunded') {
      throw new Error('Hold was refunded and cannot be released');
    }
    if (hold?.status === 'released' && hold.transactionId) {
      return { transactionId: hold.transactionId, success: true };
    }
    const transactionId = `txn-release-${holdId}`;
    this.holds.set(holdId, {
      ...(hold ?? { orderId: 'unknown', amount: 0, buyerId: 'unknown', status: 'held' as const }),
      status: 'released',
      transactionId,
    });
    this.save();
    console.info('[escrow] funds released', { transactionId, holdId, vendorId, amount: hold?.amount });
    return { transactionId, success: true };
  }

  async refund(holdId: string, reason: string, amount?: number): Promise<{ transactionId: string; success: boolean }> {
    this.load();
    const hold = this.holds.get(holdId);
    if (hold?.status === 'released') {
      throw new Error('Hold was already released and cannot be refunded');
    }
    if (hold?.status === 'refunded' && hold.transactionId) {
      return { transactionId: hold.transactionId, success: true };
    }
    const transactionId = `txn-refund-${holdId}`;
    const refundedAmount =
      typeof amount === 'number' && Number.isFinite(amount) && amount >= 0
        ? amount
        : hold?.amount;
    this.holds.set(holdId, {
      ...(hold ?? { orderId: 'unknown', amount: 0, buyerId: 'unknown', status: 'held' as const }),
      status: 'refunded',
      transactionId,
      refundedAmount,
    });
    this.save();
    console.info('[escrow] funds refunded', {
      transactionId,
      holdId,
      reason,
      amount: hold?.amount,
      refundedAmount,
    });
    return { transactionId, success: true };
  }
}

// Singleton instance
/**
 * Holds created by an Anbarr Pay payment are named `anbarr:<checkout id>` and move real
 * money through Anbarr Pay (DealGuard, server/dealGuard.ts). Every other hold, such as the
 * placeholder for a cash order, stays with the mock.
 */
export class RoutingEscrowProvider implements EscrowProvider {
  private anbarr: EscrowProvider | null = null;

  constructor(private readonly fallback: EscrowProvider) {}

  useAnbarr(provider: EscrowProvider | null): void {
    this.anbarr = provider;
  }

  private pick(holdId: string): EscrowProvider {
    if (String(holdId).startsWith('anbarr:')) {
      if (!this.anbarr) throw new Error('Anbarr Pay is not configured, so this payment cannot be moved yet');
      return this.anbarr;
    }
    return this.fallback;
  }

  async hold(orderId: string, amount: number, buyerId: string) {
    return this.fallback.hold(orderId, amount, buyerId);
  }

  async release(holdId: string, vendorId: string) {
    return this.pick(holdId).release(holdId, vendorId);
  }

  async refund(holdId: string, reason: string, amount?: number) {
    return this.pick(holdId).refund(holdId, reason, amount);
  }
}

export const escrowProvider = new RoutingEscrowProvider(new MockEscrowProvider());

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

/**
 * Auto-release configuration (days after delivery before auto-release)
 */
export const AUTO_RELEASE_CONFIG = {
  daysAfterDelivery: Number(process.env.AUTO_RELEASE_DAYS) || 7,
};