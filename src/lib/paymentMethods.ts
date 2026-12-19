import type { Order, PaymentMethod } from '../types';
import { t } from './i18n';

/** The ways to pay online, as the checkout and the order tracker show them. */
export const ONLINE_PAYMENTS = {
  anbarr: { name: 'Anbarr Pay', short: 'AP', color: '#0E6E6B', logo: '/anbarr-pay.svg' },
  orange: { name: 'Orange Money', short: 'OM', color: '#FF6600', logo: null },
  afrimoney: { name: 'Afrimoney', short: 'AM', color: '#7A1CAC', logo: null },
} as const;

export type OnlineMethod = keyof typeof ONLINE_PAYMENTS;

/** In the order the checkout lists them. */
export const ONLINE_METHODS: readonly OnlineMethod[] = ['anbarr', 'orange', 'afrimoney'];

/** The ones the checkout shows. Orange Money and Afrimoney stay known, so older orders still read right. */
export const CHECKOUT_METHODS: readonly OnlineMethod[] = ['anbarr'];

export function isOnlineMethod(method: unknown): method is OnlineMethod {
  return ONLINE_METHODS.includes(method as OnlineMethod);
}

/** What a shopper reads for any payment method. */
export function paymentMethodLabel(method: PaymentMethod): string {
  return isOnlineMethod(method) ? ONLINE_PAYMENTS[method].name : t('Pay on Delivery');
}

/** An order chosen to be paid online whose money has not arrived: it can still be paid. */
export function isWaitingForPayment(
  order: Pick<Order, 'paymentMethod' | 'paymentStatus' | 'shipmentStatus'>,
): boolean {
  return (
    isOnlineMethod(order.paymentMethod) &&
    ['awaiting_payment', 'processing', 'failed', 'expired'].includes(order.paymentStatus) &&
    !['cancelled', 'canceled'].includes(String(order.shipmentStatus || ''))
  );
}

/** The order named by an `/order/<id>` address, where Anbarr Pay sends the buyer back. */
export function orderIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/order\/([A-Za-z0-9_-]{1,80})\/?$/);
  return match ? match[1] : null;
}
