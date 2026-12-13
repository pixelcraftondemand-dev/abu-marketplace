import React, { useEffect } from 'react';
import { PackageCheck, Truck, X } from 'lucide-react';
import type { AppNotification } from '../services/api';
import type { Order } from '../types';
import { orderStatusLabel } from '../lib/orderMilestones';
import { t } from '../lib/i18n';

/** How long a milestone stays on screen before dismissing itself. */
const VISIBLE_MS = 8_000;

interface OrderMilestoneToastProps {
  notification: AppNotification;
  /** The matching order, when the buyer's list has it, so the popup can open the tracker. */
  order?: Order | null;
  onTrack: () => void;
  /** Set when the notice is about something this person sold. */
  onOpenSale?: () => void;
  onDismiss: () => void;
}

/**
 * The popup that follows a buyer's order. It fires once per milestone notification and
 * dismisses itself, so it never blocks the storefront.
 */
export const OrderMilestoneToast: React.FC<OrderMilestoneToastProps> = ({
  notification,
  order,
  onTrack,
  onOpenSale,
  onDismiss,
}) => {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [notification.id, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="order-milestone-toast"
      className="fixed bottom-20 right-4 z-[64] w-[calc(100vw-2rem)] max-w-sm animate-in slide-in-from-bottom rounded-xl border border-[#8df7c1]/40 bg-[#002541] p-3.5 text-white shadow-2xl duration-200 sm:bottom-22 sm:right-6"
    >
      <div className="flex items-start gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#8df7c1]/15">
          <Truck className="h-4 w-4 text-[#8df7c1]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black text-[#8df7c1]">{notification.title}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[#d0e4ff]">{notification.body}</p>
          {order && (
            <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-white/80">
              <PackageCheck className="h-3 w-3" aria-hidden="true" />
              {order.trackingNumber} · {orderStatusLabel(order)}
            </p>
          )}
          {order && (
            <button
              type="button"
              onClick={onTrack}
              className="mt-2 inline-flex h-7 items-center rounded-full bg-[#8df7c1] px-3 text-[11px] font-bold text-[#002541] hover:bg-[#a6fbd3]"
            >
              {t('Track order')}
            </button>
          )}
          {onOpenSale && (
            <button
              type="button"
              onClick={onOpenSale}
              className="mt-2 inline-flex h-7 items-center rounded-full bg-[#8df7c1] px-3 text-[11px] font-bold text-[#002541] hover:bg-[#a6fbd3]"
            >
              {t('Open inbox')}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t('Dismiss delivery update')}
          className="shrink-0 rounded-full p-1 text-[#d0e4ff] hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export default OrderMilestoneToast;
