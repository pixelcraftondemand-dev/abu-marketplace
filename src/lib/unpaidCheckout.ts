import type { CartItem, Order } from '../types';
import { cartItemKey } from './productOptions';

/**
 * An order placed from the basket whose online payment has not arrived. The basket stays as it
 * was until the money is there, and opening the checkout again carries on with this same order,
 * so nothing is lost and nothing is ordered twice. Kept on this device: the buyer may leave for
 * Anbarr Pay's page and come back to a freshly loaded shop.
 */
export interface UnpaidCheckout {
  userId: string;
  order: Order;
  /** What was in the basket: each line's key and how many. */
  lines: Array<{ key: string; quantity: number }>;
}

const KEY = 'abu_unpaid_checkout';
// Also in memory, for a browser that refuses storage.
let current: UnpaidCheckout | null = null;

export function rememberUnpaidCheckout(userId: string, order: Order, basket: CartItem[]): void {
  current = {
    userId,
    order,
    lines: basket.map((item) => ({ key: cartItemKey(item), quantity: item.quantity })),
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Storage full or blocked: remembered for this visit only.
  }
}

/** This person's unpaid order, if there is one. Someone else's on a shared phone stays theirs. */
export function loadUnpaidCheckout(userId: string | undefined | null): UnpaidCheckout | null {
  if (!userId) return null;
  if (!current) {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && typeof saved.order?.id === 'string' && Array.isArray(saved.lines)) current = saved;
    } catch {
      // Unreadable: the order is still in the tracker.
    }
  }
  return current?.userId === userId ? current : null;
}

export function forgetUnpaidCheckout(): void {
  current = null;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}

/** What became of it: the money arrived (or cash was chosen), it was called off, or neither yet. */
export function checkoutOutcome(
  order: Pick<Order, 'orderStatus' | 'paymentMethod' | 'paymentStatus'>,
): 'settled' | 'closed' | 'waiting' {
  if (order.orderStatus === 'cancelled' || order.orderStatus === 'refunded') return 'closed';
  return order.paymentMethod === 'cash' || order.paymentStatus === 'paid' ? 'settled' : 'waiting';
}

/** The basket without what was ordered; anything added since stays. */
export function withoutOrdered(basket: CartItem[], lines: UnpaidCheckout['lines']): CartItem[] {
  const ordered = new Map(lines.map((line) => [line.key, line.quantity]));
  return basket
    .map((item) => ({ ...item, quantity: item.quantity - (ordered.get(cartItemKey(item)) ?? 0) }))
    .filter((item) => item.quantity > 0);
}
