import React from 'react';
import { CheckCircle2, Loader2, RefreshCw, ShieldCheck, Smartphone, Wallet, XCircle } from 'lucide-react';
import type { Order, OrderPaymentView } from '../types';
import { ApiError, api } from '../services/api';
import { t } from '../lib/i18n';

const POLL_MS = 4000;
/** Monime payment codes last 30 minutes; stop asking a little after that. */
const GIVE_UP_MS = 32 * 60 * 1000;

const BRAND = {
  orange: { name: 'Orange Money', color: '#FF6600' },
  afrimoney: { name: 'Afrimoney', color: '#7A1CAC' },
} as const;

interface Props {
  order: Order;
  initialPayment: OrderPaymentView | null;
  payerPhone: string;
  /** Payment confirmed, or the buyer switched to Pay on Delivery. */
  onDone: (order: Order) => void;
}

/**
 * Waits for an Anbarr Pay mobile-money payment: shows the buyer what to do on the phone,
 * polls until the payment settles, and offers a retry or Pay on Delivery if it fails.
 */
export const MobileMoneyPayment: React.FC<Props> = ({ order, initialPayment, payerPhone, onDone }) => {
  const [payment, setPayment] = React.useState<OrderPaymentView | null>(initialPayment);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [timedOut, setTimedOut] = React.useState(false);
  const startedAt = React.useRef(Date.now());
  const finished = React.useRef(false);

  const method = (payment?.method || order.paymentMethod) as 'orange' | 'afrimoney';
  const brand = BRAND[method] || BRAND.orange;
  const waiting = !payment || payment.status === 'awaiting_payment' || payment.status === 'processing';

  const finish = React.useCallback(
    (next: Order) => {
      if (finished.current) return;
      finished.current = true;
      onDone(next);
    },
    [onDone],
  );

  React.useEffect(() => {
    if (payment?.status === 'paid') finish({ ...order, paymentStatus: 'paid' });
  }, [payment?.status, finish, order]);

  React.useEffect(() => {
    if (!waiting || timedOut) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (Date.now() - startedAt.current > GIVE_UP_MS) {
        setTimedOut(true);
        return;
      }
      try {
        const latest = await api.getOrderPayment(order.id);
        if (!cancelled && latest.payment) setPayment(latest.payment);
      } catch {
        // A dropped poll is retried on the next tick; the webhook settles the order anyway.
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [waiting, timedOut, order.id]);

  const retry = async () => {
    setBusy(true);
    setError('');
    try {
      const next = await api.retryOrderPayment(order.id, method, payerPhone);
      startedAt.current = Date.now();
      setTimedOut(false);
      setPayment(next.payment);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('The payment could not be started. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const payOnDelivery = async () => {
    setBusy(true);
    setError('');
    try {
      await api.retryOrderPayment(order.id, 'cash');
      finish({ ...order, paymentMethod: 'cash', paymentStatus: 'pending_delivery_inspection' });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not switch to Pay on Delivery. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const amount = new Intl.NumberFormat('en-US').format(order.totalSLE);

  return (
    <div className="py-3 px-1 space-y-4" aria-live="polite">
      <div className="flex items-center gap-3">
        <div
          className={`w-12 h-12 rounded-full flex items-center justify-center text-white shrink-0 ${waiting ? 'animate-pulse' : ''}`}
          style={{ backgroundColor: payment?.status === 'paid' ? '#00875A' : waiting ? brand.color : '#B42318' }}
        >
          {payment?.status === 'paid' ? (
            <CheckCircle2 className="w-6 h-6" />
          ) : waiting ? (
            <Smartphone className="w-6 h-6" />
          ) : (
            <XCircle className="w-6 h-6" />
          )}
        </div>
        <div className="min-w-0">
          <h3 className="font-extrabold text-base text-[#1A242D] dark:text-slate-100">
            {payment?.status === 'paid'
              ? t('Payment received')
              : waiting
                ? t('Approve SLE {amount} on your phone', { amount })
                : t('Payment not completed')}
          </h3>
          <p className="text-xs text-[#5A6872] dark:text-slate-400">
            {t('Order')}{' '}{order.trackingNumber} · {brand.name}
          </p>
        </div>
      </div>

      {waiting && (
        <div className="rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-[#f5faff] dark:bg-[#0E1720] p-3 space-y-2">
          <p className="text-sm font-bold text-[#0B3B60] dark:text-[#38BDF8]">
            {payment?.instruction || t('Check your phone for the {name} prompt and enter your PIN to approve.', { name: brand.name })}
          </p>
          <ol className="text-xs text-[#5A6872] dark:text-slate-400 list-decimal pl-4 space-y-0.5">
            <li>{t('Use the phone with the number ending {digits}.', { digits: payerPhone.replace(/\D/g, '').slice(-3) })}</li>
            <li>{t('Approve SLE {amount} for ABU Marketplace with your {provider} PIN.', { amount, provider: brand.name })}</li>
            <li>{t('Keep this screen open. It updates by itself when the money arrives.')}</li>
          </ol>
          <div className="flex items-center gap-2 text-xs text-[#5A6872] dark:text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{timedOut ? t('Still waiting. If you approved it, check again in a moment.') : t('Waiting for approval…')}</span>
          </div>
        </div>
      )}

      {!waiting && payment?.status !== 'paid' && (
        <div className="rounded border border-[#FECDCA] bg-[#FEF3F2] dark:bg-red-950/30 dark:border-red-900/50 p-3 text-xs text-[#B42318] dark:text-red-300">
          {payment?.message || t('The payment did not go through.')}{' '}{t('Your order is saved; nothing was charged.')}
        </div>
      )}

      <div className="flex items-start gap-2 text-[11px] text-[#00875A] dark:text-emerald-400">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span>{t('Paid through Anbarr Pay. The seller only starts preparing your order once the payment is confirmed.')}</span>
      </div>

      {error && <p className="text-xs text-[#B42318] dark:text-red-300" role="alert">{error}</p>}

      {(!waiting || timedOut) && payment?.status !== 'paid' && (
        <div className="flex flex-col sm:flex-row gap-2">
          {(payment?.canRetry || timedOut) && (
            <button
              type="button"
              disabled={busy}
              onClick={retry}
              className="flex-1 h-11 rounded font-bold text-sm text-white flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              style={{ backgroundColor: brand.color }}
            >
              <RefreshCw className="w-4 h-4" />
              {t('Try {provider} again', { provider: brand.name })}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={payOnDelivery}
            className="flex-1 h-11 rounded font-bold text-sm border border-[#00875A] text-[#00875A] dark:text-emerald-400 flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            <Wallet className="w-4 h-4" />
            {t('Pay on Delivery instead')}
          </button>
        </div>
      )}
    </div>
  );
};
