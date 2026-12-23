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

/**
 * What checkout offers: Anbarr Pay only (plus Pay on Delivery). Buyers top up their Anbarr Pay
 * wallet however they like inside Anbarr Pay; ABU never asks for Orange Money or Afrimoney.
 * Orange and Afrimoney stay above only so older orders paid that way still read correctly.
 */
export const CHECKOUT_METHODS: readonly OnlineMethod[] = ['anbarr'];

/**
 * Which mobile-money network a Sierra Leone number is on, from its first two local digits. The same
 * table as Anbarr Pay's (`src/lib/networks.ts` there), so both always agree; Anbarr Pay also checks
 * it again. Null for a number not yet long enough, or on a network Anbarr Pay can't collect from.
 */
const NETWORK_PREFIXES: Record<'orange' | 'afrimoney', string[]> = {
  orange: ['72', '73', '74', '75', '76', '78', '79'],
  afrimoney: ['30', '33', '77', '80', '88', '99'],
};

export function mobileMoneyNetwork(raw: string): 'orange' | 'afrimoney' | null {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00232')) digits = digits.slice(5);
  else if (digits.startsWith('232')) digits = digits.slice(3);
  digits = digits.replace(/^0/, '');
  if (digits.length !== 8) return null;
  const prefix = digits.slice(0, 2);
  if (NETWORK_PREFIXES.orange.includes(prefix)) return 'orange';
  if (NETWORK_PREFIXES.afrimoney.includes(prefix)) return 'afrimoney';
  return null;
}

export function isOnlineMethod(method: unknown): method is OnlineMethod {
  return ONLINE_METHODS.includes(method as OnlineMethod);
}

/** What a shopper reads for any payment method. */
export function paymentMethodLabel(method: PaymentMethod): string {
  return isOnlineMethod(method) ? ONLINE_PAYMENTS[method].name : t('Pay on Delivery');
}

/** An order chosen to be paid online whose money has not arrived: it can still be paid. */
export function isWaitingForPayment(
  order: Pick<Order, 'orderStatus' | 'paymentMethod' | 'paymentStatus' | 'shipmentStatus'>,
): boolean {
  return (
    isOnlineMethod(order.paymentMethod) &&
    ['awaiting_payment', 'processing', 'failed', 'expired', 'cancelled'].includes(order.paymentStatus) &&
    !['cancelled', 'canceled'].includes(String(order.shipmentStatus || order.orderStatus))
  );
}

/** The order named by an `/order/<id>` address, where Anbarr Pay sends the buyer back. */
export function orderIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/order\/([A-Za-z0-9_-]{1,80})\/?$/);
  return match ? match[1] : null;
}
