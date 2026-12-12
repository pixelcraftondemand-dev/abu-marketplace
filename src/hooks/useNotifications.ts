import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type AppNotification } from '../services/api';
import { useVisibilityRefresh } from './useVisibilityRefresh';

/** How many rows the header dropdown shows. */
const PREVIEW_LIMIT = 8;
/** Quiet re-read interval so notifications that land elsewhere still appear. */
const POLL_INTERVAL_MS = 30_000;

export interface UseNotificationsResult {
  items: AppNotification[];
  unreadCount: number;
  isLoading: boolean;
  /** True once the first read has answered, so an empty inbox is known to be empty. */
  hasLoaded: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

/**
 * The signed-in user's latest notifications, kept fresh for the header badge and
 * dropdown. The full inbox page pages and filters on its own.
 */
export function useNotifications(enabled: boolean): UseNotificationsResult {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const requestId = ++requestRef.current;
    try {
      const page = await api.getNotifications({ limit: PREVIEW_LIMIT });
      if (requestId !== requestRef.current) return;
      setItems(page.notifications);
      setUnreadCount(page.unreadCount);
      setHasLoaded(true);
      setError(null);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not load your notifications');
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, [enabled]);

  // A new session starts from a clean slate, so one account never sees another's badge.
  useEffect(() => {
    if (!enabled) {
      requestRef.current += 1;
      setItems([]);
      setUnreadCount(0);
      setHasLoaded(false);
      setError(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    void refresh();
  }, [enabled, refresh]);

  useVisibilityRefresh(refresh, POLL_INTERVAL_MS);

  const markRead = useCallback(
    async (id: string) => {
      const target = items.find((item) => item.id === id);
      if (!target || target.read_at) return;

      const readAt = new Date().toISOString();
      setItems((previous) =>
        previous.map((item) => (item.id === id && !item.read_at ? { ...item, read_at: readAt } : item)),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      try {
        await api.markNotificationRead(id);
      } catch (err) {
        // Put the badge back in sync with the server rather than keeping an optimistic lie.
        void refresh();
        throw err;
      }
    },
    [items, refresh],
  );

  const markAllRead = useCallback(async () => {
    if (unreadCount === 0) return;
    const readAt = new Date().toISOString();
    setItems((previous) => previous.map((item) => (item.read_at ? item : { ...item, read_at: readAt })));
    setUnreadCount(0);
    try {
      await api.markAllNotificationsRead();
      void refresh();
    } catch (err) {
      void refresh();
      throw err;
    }
  }, [unreadCount, refresh]);

  return { items, unreadCount, isLoading, hasLoaded, error, refresh, markRead, markAllRead };
}
