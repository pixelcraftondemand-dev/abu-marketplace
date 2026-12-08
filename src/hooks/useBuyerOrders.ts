import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import type { Order } from '../types';
import { useVisibilityRefresh } from './useVisibilityRefresh';

/** Quiet re-read so an order moved by a merchant or rider lands without a reload. */
const POLL_INTERVAL_MS = 30_000;

export interface UseBuyerOrdersResult {
  orders: Order[];
  refresh: () => Promise<void>;
}

/**
 * The signed-in buyer's orders, newest first, kept fresh for the inbox and the tracker.
 *
 * `api.getOrders` answers `[]` both for "no orders" and for a failed read, so an empty
 * answer never replaces a list that is already on screen.
 */
export function useBuyerOrders(enabled: boolean): UseBuyerOrdersResult {
  const [orders, setOrders] = useState<Order[]>([]);
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const requestId = ++requestRef.current;
    const next = await api.getOrders();
    if (requestId !== requestRef.current) return;
    if (next.length > 0) setOrders(next);
  }, [enabled]);

  // A new session starts from a clean slate, so one account never sees another's orders.
  useEffect(() => {
    if (!enabled) {
      requestRef.current += 1;
      setOrders([]);
      return;
    }
    void refresh();
  }, [enabled, refresh]);

  useVisibilityRefresh(refresh, POLL_INTERVAL_MS);

  return { orders, refresh };
}
