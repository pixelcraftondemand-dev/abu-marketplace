import React from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarCheck,
  CheckCircle2,
  Package,
  PackageCheck,
  ShieldCheck,
  Undo2,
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
  const [Icon, tone] = lookOf(type);
  const box = size === 'md' ? 'h-10 w-10' : 'h-8 w-8';
  const glyph = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';

  return (
    <span className={`grid shrink-0 place-items-center rounded-full ${box} ${tone}`} aria-hidden="true">
      <Icon className={glyph} />
    </span>
  );
};

const RED = 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300';
const GREEN = 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300';
const GREY = 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300';
const BLUE = 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300';

/** Orders and jobs share their endings ("order_paid…", "booking_paid"), so one list covers both. */
const LOOKS: Record<string, [icon: typeof Package, tone: string]> = {
  payment_secured: [ShieldCheck, GREEN],
  paid_in_escrow: [ShieldCheck, GREEN],
  paid: [ShieldCheck, GREEN],
  funds_released: [Wallet, GREEN],
  refunded: [Undo2, GREEN],
  delivered: [CheckCircle2, BLUE],
  confirmed: [CheckCircle2, BLUE],
  accepted: [CheckCircle2, GREEN],
  done: [CheckCircle2, BLUE],
  completed: [CheckCircle2, GREEN],
  packed: [PackageCheck, BLUE],
  handed_to_rider: [PackageCheck, BLUE],
  in_transit: [PackageCheck, BLUE],
  cancelled: [XCircle, RED],
  declined: [XCircle, RED],
  disputed: [AlertTriangle, RED],
  system: [BellRing, GREY],
};

function lookOf(type: string): [icon: typeof Package, tone: string] {
  const found = LOOKS[type.replace(/^(order|booking)_/, '')];
  if (found) return found;
  if (type.startsWith('order_')) return [Package, BLUE];
  return [type === 'booking_new' ? CalendarCheck : Wrench, BLUE];
}
