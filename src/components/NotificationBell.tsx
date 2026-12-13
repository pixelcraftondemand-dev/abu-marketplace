import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, ChevronRight, Loader2, MailOpen } from 'lucide-react';
import type { AppNotification } from '../services/api';
import { formatNotificationTime } from '../lib/notifications';
import { isSaleNotification } from '../lib/orderMilestones';
import { isEmptyStoreReminder } from '../lib/emptyStore';
import { NotificationIcon } from './NotificationIcon';
import { t } from '../lib/i18n';

export interface NotificationBellProps {
  unreadCount: number;
  items: AppNotification[];
  isLoading: boolean;
  onOpenAll: () => void;
  onMarkAllRead: () => Promise<void>;
  onRead: (id: string) => Promise<void>;
  /** Opens the inbox where a seller packs and tracks what they sold. */
  onOpenSale?: () => void;
  /** The "your store has nothing for sale" reminder opens a new product form. */
  onOpenAddProduct?: () => void;
}

/**
 * Header bell: a badge for unread notifications and a dropdown with the latest few.
 * The full inbox lives in NotificationInbox.
 */
export const NotificationBell: React.FC<NotificationBellProps> = ({
  unreadCount,
  items,
  isLoading,
  onOpenAll,
  onMarkAllRead,
  onRead,
  onOpenSale,
  onOpenAddProduct,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setIsOpen(false), []);

  // A click anywhere else, or Escape, dismisses the panel.
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, close]);

  const handleMarkAll = async () => {
    setIsMarkingAll(true);
    try {
      await onMarkAllRead();
    } catch {
      // The badge resyncs itself; the row stays visible until the next read succeeds.
    } finally {
      setIsMarkingAll(false);
    }
  };

  const openInbox = () => {
    close();
    onOpenAll();
  };

  return (
    <div ref={wrapperRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        className="relative flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full p-2 text-[#d0e4ff] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
        title={t('Notifications')}
        aria-label={unreadCount > 0 ? t('Notifications, {unreadCount} unread', { unreadCount }) : t('Notifications')}
        aria-haspopup="true"
        aria-expanded={isOpen}
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D84315] px-1 text-[9px] font-extrabold leading-none text-white ring-2 ring-[#002541]">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label={t('Notifications')}
          className="fixed inset-x-2 top-[118px] z-[70] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#16436E] dark:bg-[#00223D] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5 dark:border-[#144b77]">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
              <h2 className="text-xs font-black text-slate-900 dark:text-white">{t('Notifications')}</h2>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#D84315] px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                  {t('{count} new', { count: unreadCount })}
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAll}
                disabled={isMarkingAll}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11px] font-bold text-[#00875A] hover:bg-[#00875A]/10 disabled:opacity-60 dark:text-[#8df7c1]"
              >
                {isMarkingAll ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <MailOpen className="h-3 w-3" aria-hidden="true" />
                )}
                {t('Mark all read')}
              </button>
            )}
          </div>

          <div className="max-h-[60dvh] overflow-y-auto sm:max-h-[22rem]">
            {isLoading && items.length === 0 ? (
              <div className="flex items-center justify-center gap-2 px-3 py-8 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {t('Loading notifications')}
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-500" aria-hidden="true" />
                <p className="mt-2 text-xs font-bold text-slate-800 dark:text-white">{t('No notifications yet')}</p>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {t('Your sales and order updates will appear here.')}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#123A5C]">
                {items.map((notification) => {
                  const unread = !notification.read_at;
                  return (
                    <li key={notification.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (unread) void onRead(notification.id).catch(() => undefined);
                          if (onOpenSale && isSaleNotification(notification)) {
                            close();
                            onOpenSale();
                          }
                          if (onOpenAddProduct && isEmptyStoreReminder(notification)) {
                            close();
                            onOpenAddProduct();
                          }
                        }}
                        className={`flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/5 ${
                          unread ? 'bg-[#f1fbf7] dark:bg-[#06301f]' : ''
                        }`}
                      >
                        <NotificationIcon type={notification.type} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-slate-900 dark:text-white">
                              {notification.title}
                              {unread && (
                                <span
                                  className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#00875A] align-middle dark:bg-[#8df7c1]"
                                  aria-label={t('Unread')}
                                />
                              )}
                            </span>
                            <time className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400" dateTime={notification.created_at}>
                              {formatNotificationTime(notification.created_at)}
                            </time>
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {notification.body}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={openInbox}
            className="flex w-full items-center justify-center gap-1 border-t border-slate-200 px-3 py-2.5 text-[11px] font-bold text-[#0B3B60] hover:bg-slate-50 dark:border-[#144b77] dark:text-[#8df7c1] dark:hover:bg-white/5"
          >
            {t('View all notifications')}
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
