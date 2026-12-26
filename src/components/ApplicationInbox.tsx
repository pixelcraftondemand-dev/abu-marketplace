import React from 'react';
import { CheckCircle2, ClipboardList, Inbox, ListChecks, MailOpen, Package, ShoppingBag, X, XCircle } from 'lucide-react';
import type { InboxMessage } from '../lib/inbox';
import { SaleTracking, type SaleChanged } from './SaleTracking';
import { ShareOnWhatsApp } from './ShareOnWhatsApp';
import { t } from '../lib/i18n';

interface ApplicationInboxProps {
  isOpen: boolean;
  onClose: () => void;
  messages: InboxMessage[];
  unreadCount: number;
  onMarkAllRead: () => void;
  onOpenApplications: () => void;
  /** Opens the merchant dashboard so the store owner can process the sale. */
  onOpenOrder?: (orderId: string) => void;
  /** The seller moved an order on, or turned it down, without leaving the inbox. */
  onSaleChanged: SaleChanged;
  /** Opens the bulk screen, to pack or send out many orders at once. */
  onOpenBulk?: () => void;
}

const formatMessageDate = (value: string): string => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
};

/** The merchant's decision inbox: one place for receipts, approvals and rejections. */
export const ApplicationInbox: React.FC<ApplicationInboxProps> = ({
  isOpen,
  onClose,
  messages,
  unreadCount,
  onMarkAllRead,
  onOpenApplications,
  onOpenOrder,
  onSaleChanged,
  onOpenBulk,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="application-inbox-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88svh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border-2 border-slate-200 bg-white shadow-2xl dark:border-[#0E446D] dark:bg-[#00223D]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-[#002541] px-4 py-3 text-white dark:border-[#144b77]">
          <div className="flex items-center gap-2">
            <Inbox className="h-5 w-5 text-[#8df7c1]" aria-hidden="true" />
            <div>
              <h2 id="application-inbox-title" className="text-sm font-black">
                {t('Inbox')}
              </h2>
              <p className="text-[11px] text-[#cce6fe]">
                {unreadCount > 0 ? (unreadCount === 1 ? t('1 unread message') : t('{count} unread messages', { count: unreadCount })) : t('You are all caught up')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-[#8df7c1]/50 px-2.5 text-[11px] font-bold text-[#8df7c1] hover:bg-[#8df7c1]/10"
              >
                <MailOpen className="h-3.5 w-3.5" aria-hidden="true" />
                {t('Mark all read')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close inbox')}
              className="rounded-full bg-black/40 p-1.5 text-white hover:bg-black/60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          {messages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center dark:border-[#1E2E3D] dark:bg-[#0E1720]">
              <Inbox className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
              <p className="mt-2 text-xs font-bold text-slate-800 dark:text-white">{t('No messages yet')}</p>
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                {t('When someone buys from you, the order appears here. So do updates about your applications.')}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {messages.map((message) => {
                const isOrder = message.kind === 'order';
                const approved = !isOrder && message.status === 'approved';
                const rejected = !isOrder && message.status === 'rejected';
                return (
                  <li
                    key={message.id}
                    className={`rounded-xl border p-3 ${
                      message.unread
                        ? 'border-[#00875A]/45 bg-[#f2fbf6] dark:border-[#8df7c1]/40 dark:bg-[#06301f]'
                        : 'border-slate-200 bg-white dark:border-[#1E2E3D] dark:bg-[#0E1720]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                          isOrder
                            ? 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                            : approved
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : rejected
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                        }`}
                      >
                        {isOrder ? (
                          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                        ) : approved ? (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        ) : rejected ? (
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ClipboardList className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {message.title}
                            {message.unread && (
                              <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#00875A] align-middle dark:bg-[#8df7c1]" aria-label={t('Unread')} />
                            )}
                          </p>
                          <time className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400" dateTime={message.date}>
                            {formatMessageDate(message.date)}
                          </time>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
                          {message.body}
                        </p>
                        {message.share && (
                          <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-2 dark:border-emerald-800/60 dark:bg-emerald-950/30">
                            <p className="mb-1.5 text-[10px] leading-snug text-slate-700 dark:text-slate-300">
                              {message.applicationKind === 'store'
                                ? t('Once your products are in, send your store to your customers. They can order and pay when it is delivered.')
                                : t('Send it to your customers. They see the photo and price, and pay when it is delivered.')}
                            </p>
                            <ShareOnWhatsApp link={message.share.link} message={message.share.message} />
                          </div>
                        )}
                        {message.sale && <SaleTracking sale={message.sale} onChanged={onSaleChanged} />}
                        {isOrder && message.orderId && onOpenOrder && (
                          <button
                            type="button"
                            onClick={() => onOpenOrder(message.orderId!)}
                            className="mt-2 inline-flex h-7 items-center gap-1 rounded border border-[#0B3B60] px-2 text-[10px] font-bold text-[#0B3B60] hover:bg-[#eaf5ff] dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Package className="h-3 w-3" aria-hidden="true" />
                            {t('Open in my store')}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-2 border-t border-slate-200 p-3 dark:border-[#144b77]">
          {onOpenBulk && (
            <button
              type="button"
              onClick={onOpenBulk}
              className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0B3B60] text-xs font-bold text-white hover:bg-[#002541]"
            >
              <ListChecks className="h-4 w-4" aria-hidden="true" />
              {t('Process many orders')}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenApplications}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#00875A] text-xs font-bold text-white hover:bg-[#00704A]"
          >
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            {t('View my applications')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ApplicationInbox;
