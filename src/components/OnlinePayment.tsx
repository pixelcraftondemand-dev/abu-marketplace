import React from 'react';
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, ShieldCheck, Smartphone, Wallet, XCircle } from 'lucide-react';
import type { Order, OrderPaymentView } from '../types';
import { ApiError, api } from '../services/api';
import { ONLINE_PAYMENTS, type OnlineMethod } from '../lib/paymentMethods';
import { t } from '../lib/i18n';

const POLL_MS = 4000;
/** Monime payment codes last 30 minutes, wallet checkouts an hour; stop asking a little after. */
const GIVE_UP_MS = { phone: 32 * 60 * 1000, wallet: 62 * 60 * 1000 };

/** An order whose payment never got as far as a request: nothing was charged, so offer it again. */
function notStarted(method: OnlineMethod): OrderPaymentView {
  return {
    status: 'failed',
    method,
    attempt: 0,
    instruction: null,
    message: t('The payment did not go through.'),
    canRetry: true,
    updatedAt: '',
  };
}

interface Props {
  order: Order;
  /** Null when the screen opens on an order placed earlier: the server is asked at once. */
  initialPayment: OrderPaymentView | null;
  payerPhone: string;
  /** Payment confirmed, or the buyer switched to Pay on Delivery. */
  onDone: (order: Order) => void;
}

/**
 * Waits for an online payment: tells the buyer what to do on their phone, or links to Anbarr
 * Pay's page for a wallet payment, polls until it settles, and offers a retry or Pay on
 * Delivery if it does not.
 */
export const OnlinePayment: React.FC<Props> = ({ order, initialPayment, payerPhone, onDone }) => {
  const [payment, setPayment] = React.useState<OrderPaymentView | null>(initialPayment);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [timedOut, setTimedOut] = React.useState(false);
  const startedAt = React.useRef(Date.now());
  const finished = React.useRef(false);

  const method = (payment?.method || order.paymentMethod) as OnlineMethod;
  const brand = ONLINE_PAYMENTS[method] || ONLINE_PAYMENTS.anbarr;
  const wallet = method === 'anbarr';
  const waiting = !payment || payment.status === 'awaiting_payment' || payment.status === 'processing';
  const known = payment !== null;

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
    const ask = async () => {
      if (Date.now() - startedAt.current > GIVE_UP_MS[wallet ? 'wallet' : 'phone']) {
        setTimedOut(true);
        return;
      }
      try {
        const latest = await api.getOrderPayment(order.id);
        if (cancelled) return;
        if (latest.payment) setPayment(latest.payment);
        else if (!known) setPayment(notStarted(method));
      } catch {
        // A dropped poll is retried on the next tick; the webhook settles the order anyway.
      }
    };
    if (!known) void ask();
    const timer = window.setInterval(ask, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [waiting, timedOut, order.id, method, wallet, known]);

  const retry = async () => {
    setBusy(true);
    setError('');
    try {
      const next = await api.retryOrderPayment(order.id, method, payerPhone);
      startedAt.current = Date.now();
      setTimedOut(false);
      setPayment(next.payment);
      if (next.payment?.checkoutUrl) window.location.assign(next.payment.checkoutUrl);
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
            wallet ? <Wallet className="w-6 h-6" /> : <Smartphone className="w-6 h-6" />
          ) : (
            <XCircle className="w-6 h-6" />
          )}
        </div>
        <div className="min-w-0">
          <h3 className="font-extrabold text-base text-[#1A242D] dark:text-slate-100">
            {payment?.status === 'paid'
              ? t('Payment received')
              : waiting
                ? wallet
                  ? t('Finish paying SLE {amount} in Anbarr Pay', { amount })
                  : t('Approve SLE {amount} on your phone', { amount })
                : t('Payment not completed')}
          </h3>
          <p className="text-xs text-[#5B6874] dark:text-slate-400">
            {t('Order')}{' '}{order.trackingNumber} · {brand.name}
          </p>
        </div>
      </div>

      {waiting && wallet && (
        <div className="rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-[#f5faff] dark:bg-[#0E1720] p-3 space-y-3">
          <p className="text-xs text-[#33414D] dark:text-slate-300">
            {t('Open Anbarr Pay, type your phone number, and approve with your PIN in your Anbarr Pay app. Your order updates here by itself once it is paid.')}
          </p>
          {payment?.checkoutUrl && (
            <a
              href={payment.checkoutUrl}
              className="w-full h-11 rounded font-bold text-sm text-white flex items-center justify-center gap-2"
              style={{ backgroundColor: brand.color }}
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              {t('Open Anbarr Pay')}
            </a>
          )}
          <div className="flex items-center gap-2 text-xs text-[#5B6874] dark:text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{t('Waiting for the payment…')}</span>
          </div>
        </div>
      )}

      {waiting && !wallet && (
        <div className="rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-[#f5faff] dark:bg-[#0E1720] p-3 space-y-2">
          <p className="text-sm font-bold text-[#0B3B60] dark:text-[#38BDF8]">
            {payment?.instruction || t('Check your phone for the {name} prompt and enter your PIN to approve.', { name: brand.name })}
          </p>
          <ol className="text-xs text-[#5B6874] dark:text-slate-400 list-decimal pl-4 space-y-0.5">
            <li>{t('Use the phone with the number ending {digits}.', { digits: payerPhone.replace(/\D/g, '').slice(-3) })}</li>
            <li>{t('Approve SLE {amount} for ABU Marketplace with your {provider} PIN.', { amount, provider: brand.name })}</li>
            <li>{t('Keep this screen open. It updates by itself when the money arrives.')}</li>
          </ol>
          <div className="flex items-center gap-2 text-xs text-[#5B6874] dark:text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{timedOut ? t('Still waiting. If you approved it, check again in a moment.') : t('Waiting for approval…')}</span>
          </div>
        </div>
      )}

      {!waiting && payment?.status !== 'paid' && (
        <div className="rounded border border-[#FECDC6] bg-[#FFF2F0] dark:bg-red-950/30 dark:border-red-900/50 p-3 text-xs text-[#B42318] dark:text-red-300">
          {payment?.message || t('The payment did not go through.')}{' '}{t('Your order is saved; nothing was charged.')}
        </div>
      )}

      <div className="flex items-start gap-2 text-[11px] text-[#00875A] dark:text-emerald-400">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span>{t('Protected by DealGuard. The seller is paid only after you receive your order. If it doesn’t come, you get your money back.')}</span>
      </div>

      {error && <p className="text-xs text-[#B42318] dark:text-red-300" role="alert">{error}</p>}

      {/* A prompt on a phone cannot be withdrawn; an unpaid wallet checkout can be closed. */}
      {(!waiting || timedOut || (wallet && known)) && payment?.status !== 'paid' && (
        <div className="flex flex-col sm:flex-row gap-2">
          {(payment?.canRetry || timedOut) && (
            <button
              type="button"
              disabled={busy}
              onClick={retry}
              className="sm:flex-1 h-11 shrink-0 rounded font-bold text-sm text-white flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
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
            className="sm:flex-1 h-11 shrink-0 rounded font-bold text-sm border border-[#00875A] text-[#00875A] dark:text-emerald-400 flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            <Wallet className="w-4 h-4" />
            {t('Pay on Delivery instead')}
          </button>
        </div>
      )}
    </div>
  );
};
