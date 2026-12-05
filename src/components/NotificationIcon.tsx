import React from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarCheck,
  CheckCircle2,
  Package,
  PackageCheck,
  ShieldCheck,
  Wallet,
  Wrench,
  XCircle,
} from 'lucide-react';

interface NotificationIconProps {
  type: string;
  /** Size of the round background. */
  size?: 'sm' | 'md';
}

/** A round, colour-coded icon for a notification type. */
export const NotificationIcon: React.FC<NotificationIconProps> = ({ type, size = 'sm' }) => {
  const Icon = iconFor(type);
  const tone = toneFor(type);
  const box = size === 'md' ? 'h-10 w-10' : 'h-8 w-8';
  const glyph = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';

  return (
    <span className={`grid shrink-0 place-items-center rounded-full ${box} ${tone}`} aria-hidden="true">
      <Icon className={glyph} />
    </span>
  );
};

function iconFor(type: string) {
  if (type === 'payment_secured' || type === 'order_paid_in_escrow') return ShieldCheck;
  if (type === 'order_funds_released' || type === 'booking_funds_released') return Wallet;
  if (type === 'order_delivered' || type === 'order_confirmed') return CheckCircle2;
  if (type === 'order_packed' || type === 'order_handed_to_rider' || type === 'order_in_transit') return PackageCheck;
  if (type === 'order_cancelled' || type === 'booking_cancelled') return XCircle;
  if (type === 'order_disputed') return AlertTriangle;
  if (type === 'booking_new' || type === 'booking_funds_released') return CalendarCheck;
  if (type === 'system') return BellRing;
  if (type.startsWith('order_')) return Package;
  return Wrench;
}

function toneFor(type: string): string {
  if (type === 'order_cancelled' || type === 'booking_cancelled' || type === 'order_disputed') {
    return 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300';
  }
  if (type === 'payment_secured' || type === 'order_paid_in_escrow' || type === 'order_funds_released' || type === 'booking_funds_released') {
    return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300';
  }
  if (type === 'system') {
    return 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300';
  }
  return 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300';
}
