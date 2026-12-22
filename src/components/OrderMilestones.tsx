import React from 'react';
import { Check, CreditCard, Home, Package, ShoppingBag, Truck } from 'lucide-react';
import type { Order } from '../types';
import { t } from '../lib/i18n';
import { orderReached, orderStopped } from '../lib/orderMilestones';
import { isOnlineMethod } from '../lib/paymentMethods';

type Stage = { key: string; label: string; Icon: typeof Check; done: boolean };

/** The milestones for one order, in order. "Paid" is shown only for orders paid online. */
export function orderMilestones(order: Order): Stage[] {
  const rank = orderReached(order);
  const paidOnline = isOnlineMethod(order.paymentMethod);
  const stages: Stage[] = [{ key: 'placed', label: t('Placed'), Icon: ShoppingBag, done: true }];
  if (paidOnline) {
    stages.push({
      key: 'paid',
      label: t('Paid'),
      Icon: CreditCard,
      done: order.paymentStatus === 'paid' || order.paymentStatus === 'refunded' || rank >= 1,
    });
  }
  stages.push(
    { key: 'packed', label: t('Packed'), Icon: Package, done: rank >= 1 },
    { key: 'in_transit', label: t('On the way'), Icon: Truck, done: rank >= 2 },
    { key: 'delivered', label: t('Delivered'), Icon: Home, done: rank >= 3 },
  );
  return stages;
}

/**
 * The straight line across the top of the tracker: each milestone a dot, filled up to
 * where the order has really got to, with the next one gently pulsing.
 */
export const OrderMilestones: React.FC<{ order: Order }> = ({ order }) => {
  const stages = orderMilestones(order);
  const reached = stages.filter((stage) => stage.done).length - 1;
  const current = Math.min(reached + 1, stages.length - 1);
  const fill = stages.length > 1 ? (reached / (stages.length - 1)) * 100 : 100;
  // Nothing comes next on an order that was cancelled or is with support.
  const finished = reached === stages.length - 1 || orderStopped(order);

  return (
    <div
      role="group"
      aria-label={t('Order progress: {done} of {total} milestones reached', { done: reached + 1, total: stages.length })}
      className="rounded-xl border border-[#DCE1E5] bg-white px-3 pb-3 pt-4 dark:border-[#1E2E3D] dark:bg-[#0E1C29]"
    >
      <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>
        {/* The line runs from the first dot's centre to the last one's. */}
        <div
          aria-hidden="true"
          className="absolute top-4 h-1 rounded-full bg-[#E3E8EC] dark:bg-[#1E2E3D]"
          style={{ left: `${50 / stages.length}%`, right: `${50 / stages.length}%` }}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#00875A] to-[#00A36C] transition-[width] duration-700 ease-out motion-reduce:transition-none"
            style={{ width: `${fill}%` }}
          />
        </div>
        {stages.map((stage, index) => {
          const isNext = !finished && index === current;
          return (
            <li key={stage.key} className="relative flex flex-col items-center text-center">
              <span
                className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 transition-colors ${
                  stage.done
                    ? 'border-[#00875A] bg-[#00875A] text-white shadow-sm'
                    : isNext
                      ? 'border-[#00875A] bg-white text-[#00875A] dark:bg-[#0E1C29]'
                      : 'border-[#DCE1E5] bg-white text-[#9AA6B1] dark:border-[#2A3E50] dark:bg-[#0E1C29]'
                }`}
              >
                {isNext && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full border-2 border-[#00875A] motion-safe:animate-ping opacity-40"
                  />
                )}
                {stage.done ? <Check className="h-4 w-4" aria-hidden="true" /> : <stage.Icon className="h-4 w-4" aria-hidden="true" />}
              </span>
              <span
                className={`mt-1.5 text-[11px] font-bold leading-tight ${
                  stage.done ? 'text-[#0B3B60] dark:text-slate-100' : isNext ? 'text-[#00875A]' : 'text-[#7A8794]'
                }`}
              >
                {stage.label}
                <span className="sr-only">{stage.done ? ` (${t('done')})` : isNext ? ` (${t('next')})` : ''}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
};
