import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Loader2, MailOpen, Package, X } from 'lucide-react';
import { api, type AppNotification, type NotificationCategory } from '../services/api';
import type { Order } from '../types';
import { formatNotificationTime, NOTIFICATION_FILTERS } from '../lib/notifications';
import { isFinishedOrder, isSaleNotification, orderStatusLabel } from '../lib/orderMilestones';
import { isEmptyStoreReminder } from '../lib/emptyStore';
import { useVisibilityRefresh } from '../hooks/useVisibilityRefresh';
import { NotificationIcon } from './NotificationIcon';
import { formatMoney, isCurrencyCode } from '../lib/westAfrica';
import { t } from '../lib/i18n';

const PAGE_SIZE = 20;
/** Quiet re-read while the inbox stays open, so new rows land without a reload. */
const POLL_INTERVAL_MS = 30_000;

interface NotificationInboxProps {
  isOpen: boolean;
  onClose: () => void;
  onMarkAllRead: () => Promise<void>;
  onRead: (id: string) => Promise<void>;
  /** The signed-in buyer's orders, shown with their live status above the notifications. */
  orders?: Order[];
  onOpenOrder?: (order: Order) => void;
  /** Opens the inbox where a seller packs and tracks what they sold. */
  onOpenSale?: () => void;
  /** The "your store has nothing for sale" reminder opens a new product form. */
  onOpenAddProduct?: () => void;
}

/**
 * The full notification inbox: filter tabs, newest-first rows, paginated with
 * "Load more". The header bell shows the latest few; this page shows everything.
 */
export const NotificationInbox: React.FC<NotificationInboxProps> = ({
  isOpen,
  onClose,
  onMarkAllRead,
  onRead,
  orders = [],
  onOpenOrder,
  onOpenSale,
  onOpenAddProduct,
}) => {
  const [filter, setFilter] = useState<NotificationCategory>('all');
  const [rows, setRows] = useState<AppNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filter switches invalidate in-flight reads; polling does not.
  const generationRef = useRef(0);
  const rowsLengthRef = useRef(0);
  const filterRef = useRef(filter);

  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);

  const replaceRows = useCallback((next: AppNotification[]) => {
    rowsLengthRef.current = next.length;
    setRows(next);
  }, []);

  const fetchFirstPage = useCallback(
    async (category: NotificationCategory) => {
      const generation = ++generationRef.current;
      setIsLoading(true);
      setError(null);
      try {
        const page = await api.getNotifications({ category, limit: PAGE_SIZE, offset: 0 });
        if (generation !== generationRef.current) return;
        replaceRows(page.notifications);
        setTotal(page.total);
        setUnreadCount(page.unreadCount);
      } catch (err) {
        if (generation !== generationRef.current) return;
        setError(err instanceof Error ? err.message : t('Could not load your notifications'));
      } finally {
        if (generation === generationRef.current) setIsLoading(false);
      }
    },
    [replaceRows],
  );

  useEffect(() => {
    if (!isOpen) {
      generationRef.current += 1;
      replaceRows([]);
      setTotal(0);
      setError(null);
      setIsLoading(false);
      setIsLoadingMore(false);
      return;
    }
    void fetchFirstPage(filter);
  }, [isOpen, filter, fetchFirstPage, replaceRows]);

  /** Re-reads the rows already on screen without dropping any loaded pages. */
  const refreshVisibleRows = useCallback(async () => {
    if (!isOpen) return;
    const generation = generationRef.current;
    const category = filterRef.current;
    try {
      const page = await api.getNotifications({
        category,
        limit: Math.max(PAGE_SIZE, rowsLengthRef.current),
        offset: 0,
      });
      if (generation !== generationRef.current) return;
      replaceRows(page.notifications);
      setTotal(page.total);
      setUnreadCount(page.unreadCount);
    } catch {
      // A failed poll keeps the rows the shopper is already reading.
    }
  }, [isOpen, replaceRows]);

  useVisibilityRefresh(refreshVisibleRows, POLL_INTERVAL_MS);

  // Escape closes the inbox, like the other full-screen dialogs.
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const loadMore = async () => {
    if (isLoading || isLoadingMore || rows.length >= total) return;
    const generation = generationRef.current;
    const category = filterRef.current;
    const offset = rows.length;
    setIsLoadingMore(true);
    setError(null);
    try {
      const page = await api.getNotifications({ category, limit: PAGE_SIZE, offset });
      if (generation !== generationRef.current) return;
      setRows((previous) => {
        const seen = new Set(previous.map((row) => row.id));
        const next = [...previous, ...page.notifications.filter((row) => !seen.has(row.id))];
        rowsLengthRef.current = next.length;
        return next;
      });
      setTotal(page.total);
      setUnreadCount(page.unreadCount);
    } catch (err) {
      if (generation === generationRef.current) {
        setError(err instanceof Error ? err.message : t('Could not load more notifications'));
      }
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleRowClick = (notification: AppNotification) => {
    if (isSaleNotification(notification)) onOpenSale?.();
    if (isEmptyStoreReminder(notification)) onOpenAddProduct?.();
    if (notification.read_at) return;
    const readAt = new Date().toISOString();
    setRows((previous) =>
      previous.map((row) =>
        row.id === notification.id && !row.read_at ? { ...row, read_at: readAt } : row,
      ),
    );
    setUnreadCount((count) => Math.max(0, count - 1));
    void onRead(notification.id).catch(() => {
      // The badge resyncs on failure; re-read the page to match the server.
      void fetchFirstPage(filterRef.current);
    });
  };

  const handleMarkAll = async () => {
    setIsMarkingAll(true);
    setError(null);
    try {
      await onMarkAllRead();
      const readAt = new Date().toISOString();
      setRows((previous) => previous.map((row) => (row.read_at ? row : { ...row, read_at: readAt })));
      setUnreadCount(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not mark your notifications as read'));
    } finally {
      setIsMarkingAll(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="notification-inbox-title"
      className="fixed inset-0 z-[65] flex flex-col bg-[#FAF9F6] text-[#1A242D] dark:bg-[#091118] dark:text-[#F1F5F9]"
    >
      <header className="shrink-0 border-b border-slate-200 bg-[#002541] text-white dark:border-[#144b77]">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-3 py-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#8df7c1]/15">
              <Bell className="h-5 w-5 text-[#8df7c1]" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 id="notification-inbox-title" className="truncate text-sm font-black">
                {t('Notifications')}
              </h1>
              <p className="text-[11px] text-[#d0e4ff]">
                {unreadCount > 0
                  ? (unreadCount === 1 ? t('1 unread notification') : t('{count} unread notifications', { count: unreadCount }))
                  : t('You are all caught up')}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAll}
                disabled={isMarkingAll}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[#8df7c1]/50 px-2.5 text-[11px] font-bold text-[#8df7c1] hover:bg-[#8df7c1]/10 disabled:opacity-60"
              >
                {isMarkingAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <MailOpen className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{t('Mark all read')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close notifications')}
              className="rounded-full bg-black/30 p-1.5 text-white hover:bg-black/50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl px-2 pb-2 sm:px-4">
          <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label={t('Notification filters')}>
            {NOTIFICATION_FILTERS.map((option) => {
              const active = filter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(option.id)}
                  className={`h-8 shrink-0 rounded-full px-3 text-[11px] font-bold transition-colors ${
                    active
                      ? 'bg-[#8df7c1] text-[#002541]'
                      : 'text-[#d0e4ff] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {t(option.label)}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-3 py-3 sm:px-4">
          {error && (
            <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Every order the buyer has, with the status a merchant or rider just moved it to. */}
          {orders.length > 0 && (filter === 'all' || filter === 'orders') && (
            <section aria-labelledby="inbox-orders-title" className="mb-4">
              <div className="mb-1.5 flex items-baseline justify-between px-1">
                <h2
                  id="inbox-orders-title"
                  className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  {t('Your orders')}
                </h2>
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {t('{count} in progress', { count: orders.filter((order) => !isFinishedOrder(order)).length })}
                </span>
              </div>
              <ul className="space-y-2">
                {orders.map((order) => {
                  const finished = isFinishedOrder(order);
                  const itemCount = order.items.reduce((sum, line) => sum + line.quantity, 0);
                  return (
                    <li key={order.id}>
                      <button
                        type="button"
                        onClick={() => onOpenOrder?.(order)}
                        className="flex w-full items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition-colors hover:bg-slate-50 dark:border-[#1E2E3D] dark:bg-[#0E1720] dark:hover:bg-[#122334]"
                      >
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#0B3B60]/10 text-[#0B3B60] dark:bg-[#8df7c1]/10 dark:text-[#8df7c1]">
                          <Package className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {order.trackingNumber}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                finished
                                  ? 'bg-slate-100 text-slate-600 dark:bg-slate-700/40 dark:text-slate-300'
                                  : 'bg-[#00875A]/10 text-[#00875A] dark:bg-[#8df7c1]/15 dark:text-[#8df7c1]'
                              }`}
                            >
                              {orderStatusLabel(order)}
                            </span>
                          </span>
                          <span className="mt-0.5 block text-[11px] text-slate-700 dark:text-slate-300">
                            {itemCount === 1
                              ? t('1 item to {destination}', { destination: order.destination.name })
                              : t('{count} items to {destination}', { count: itemCount, destination: order.destination.name })}{' '}·{' '}
                            {formatMoney(order.totalSLE, isCurrencyCode(order.currency) ? order.currency : 'SLE')}
                          </span>
                          <span className="mt-0.5 block text-[10px] text-slate-500 dark:text-slate-400">
                            {t('Placed {when}', { when: formatNotificationTime(order.placedAt) })}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {isLoading && rows.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {t('Loading notifications')}
            </div>
          ) : rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-[#1E2E3D] dark:bg-[#0E1720]">
              <Bell className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-500" aria-hidden="true" />
              <p className="mt-2 text-sm font-bold text-slate-800 dark:text-white">
                {filter === 'all'
                  ? t('No notifications yet')
                  : t('Nothing in {filter} yet', { filter: t(NOTIFICATION_FILTERS.find((option) => option.id === filter)?.label ?? 'All') })}
              </p>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                {t('Your sales, order updates and service bookings will appear here.')}
              </p>
            </div>
          ) : (
            <>
              <ul className="space-y-2">
                {rows.map((notification) => {
                  const unread = !notification.read_at;
                  return (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => handleRowClick(notification)}
                        className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition-colors ${
                          unread
                            ? 'border-[#00875A]/45 bg-[#f1fbf7] hover:bg-[#e7f7ef] dark:border-[#8df7c1]/40 dark:bg-[#06301f] dark:hover:bg-[#083a26]'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-[#1E2E3D] dark:bg-[#0E1720] dark:hover:bg-[#122334]'
                        }`}
                      >
                        <NotificationIcon type={notification.type} size="md" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {notification.title}
                              {unread && (
                                <span
                                  className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#00875A] align-middle dark:bg-[#8df7c1]"
                                  aria-label={t('Unread')}
                                />
                              )}
                            </span>
                            <time
                              className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400"
                              dateTime={notification.created_at}
                            >
                              {formatNotificationTime(notification.created_at)}
                            </time>
                          </span>
                          <span className="mt-1 block whitespace-pre-line text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                            {notification.body}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-3 flex flex-col items-center gap-2 pb-4">
                <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {t('Showing {shown} of {total}', { shown: rows.length, total })}
                </p>
                {rows.length < total && (
                  <button
                    type="button"
                    onClick={() => void loadMore()}
                    disabled={isLoadingMore}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#0B3B60]/25 bg-white px-4 text-xs font-bold text-[#0B3B60] hover:bg-[#eaf5ff] disabled:opacity-60 dark:border-[#8df7c1]/30 dark:bg-[#0E1720] dark:text-[#8df7c1] dark:hover:bg-[#122334]"
                  >
                    {isLoadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                    {t('Load more')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default NotificationInbox;
