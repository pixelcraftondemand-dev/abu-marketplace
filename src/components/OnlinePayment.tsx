import React from 'react';
import { CheckCircle2, ExternalLink, Loader2, Send, ShieldCheck, Smartphone, Wallet } from 'lucide-react';
import type { OrderPaymentView, PaymentMethod, PaymentStatus } from '../types';
import { ApiError, api } from '../services/api';
import { ONLINE_PAYMENTS } from '../lib/paymentMethods';
import { loadSavedDetails, rememberDetails } from '../lib/savedDetails';
import { formatMoney } from '../lib/westAfrica';
import { t } from '../lib/i18n';
import { PaymentMark } from './PaymentMark';

const POLL_MS = 4000;
/** An Anbarr Pay checkout stays open for an hour; stop asking a little after. */
const GIVE_UP_MS = 62 * 60 * 1000;
const BRAND = ONLINE_PAYMENTS.anbarr;

const FIELD =
  'h-11 w-full rounded border bg-white px-3 text-base text-[#1A242D] focus:border-[#0E6E6B] dark:bg-[#0E1720] dark:text-slate-100';

/**
 * Anbarr Pay's checkout inside this page. Everything the buyer types (number or email, the code,
 * the PIN) goes into Anbarr Pay's frame; this page never sees it. A message from the frame only
 * makes this screen ask ABU's server at once: the order counts as paid when Anbarr Pay's signed
 * webhook (or ABU's own check with Anbarr Pay) says so, never because of a message.
 */
export const AnbarrFrame: React.FC<{
  src: string;
  onSettled: () => void;
  onClose: () => void;
}> = ({ src, onSettled, onClose }) => {
  const frame = React.useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = React.useState(420);
  const origin = React.useMemo(() => {
    try {
      return new URL(src).origin;
    } catch {
      return '';
    }
  }, [src]);

  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!origin || event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      const type = typeof event.data?.type === 'string' ? event.data.type : '';
      if (type === 'anbarr:embed.resize') {
        const next = Number(event.data?.data?.height);
        if (Number.isFinite(next)) setHeight(Math.min(900, Math.max(260, Math.round(next))));
      } else if (type === 'anbarr:payment.success') {
        onSettled();
      } else if (type === 'anbarr:payment.close') {
        onClose();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [origin, onSettled, onClose]);

  if (!origin) return null;
  return (
    <iframe
      ref={frame}
      src={src}
      title={t('Pay with Anbarr Pay')}
      // "Dial it now" opens the phone's own dialler from inside the frame, and "Copy" copies the code.
      allow="publickey-credentials-get; clipboard-write"
      sandbox="allow-scripts allow-same-origin allow-forms allow-top-navigation-to-custom-protocols"
      referrerPolicy="strict-origin-when-cross-origin"
      style={{ height }}
      className="w-full rounded border border-[#DCE1E5] bg-white dark:border-[#1E2E3D]"
    />
  );
};

/** True when this could be a phone number; Anbarr Pay checks it again. */
export const looksLikeANumber = (value: string) => value.replace(/\D/g, '').length >= 8;

/** The number of the buyer's Anbarr Pay account: where the request to pay goes. */
export const AnbarrNumberField: React.FC<{
  value: string;
  onChange: (value: string) => void;
  error?: string;
}> = ({ value, onChange, error }) => {
  const id = React.useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-bold text-[#1A242D] dark:text-slate-200">
        {t('Your Anbarr Pay number')}
      </label>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        maxLength={24}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="076 123 456"
        aria-invalid={Boolean(error)}
        aria-describedby={`${id}-note`}
        className={`${FIELD} ${error ? 'border-red-400 dark:border-red-700' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'}`}
      />
      <p
        id={`${id}-note`}
        role={error ? 'alert' : undefined}
        className={`mt-1 text-[11px] ${error ? 'font-medium text-red-700 dark:text-red-300' : 'text-[#5B6874] dark:text-slate-400'}`}
      >
        {error || t('The payment appears in your Anbarr Pay app. Approve it there with your PIN, without signing in here.')}
      </p>
    </div>
  );
};

/** What is being paid: an order, or a job an artisan has accepted. */
export interface Payable {
  id: string;
  trackingNumber: string;
  totalSLE: number;
}

interface Props {
  order: Payable;
  /** Paying an artisan for a job rather than a seller for a parcel: only the words differ. */
  job?: boolean;
  /** Null when the screen opens on something placed earlier: the server is asked at once. */
  initialPayment: OrderPaymentView | null;
  /** Filled in as the Anbarr Pay number until this person has used another one. */
  payerPhone: string;
  /** Whose number is remembered on this device. */
  userId?: string;
  /** The payment arrived, or they chose to pay in cash. */
  onDone: (settled: { paymentMethod: PaymentMethod; paymentStatus: PaymentStatus }) => void;
}

/**
 * Pays from an Anbarr Pay wallet without leaving ABU: the buyer types their number, approves the
 * payment in their own app with their PIN, and this screen notices. Anbarr Pay's page and cash
 * stay one tap away.
 */
export const OnlinePayment: React.FC<Props> = ({ order, job = false, initialPayment, payerPhone, userId, onDone }) => {
  const [payment, setPayment] = React.useState<OrderPaymentView | null>(initialPayment);
  const [loaded, setLoaded] = React.useState(initialPayment !== null);
  const [phone, setPhone] = React.useState(() => loadSavedDetails(userId).wallet || payerPhone);
  const [phoneError, setPhoneError] = React.useState('');
  const [changing, setChanging] = React.useState(false);
  const [busy, setBusy] = React.useState<'' | 'app' | 'page' | 'cash'>('');
  const [error, setError] = React.useState('');
  const [timedOut, setTimedOut] = React.useState(false);
  /** The buyer chose to have it sent to their app instead of paying in the frame. */
  const [useApp, setUseApp] = React.useState(false);
  const startedAt = React.useRef(Date.now());
  const finished = React.useRef(false);

  const open = payment?.status === 'awaiting_payment' || payment?.status === 'processing';
  const paid = payment?.status === 'paid';
  /** An older order whose network is asking for a PIN on the phone right now. */
  const prompt = open && payment.method !== 'anbarr';
  const inApp = open && !prompt && Boolean(payment.askedOn) && !changing;
  // The frame shows only on the page origin Anbarr Pay allows it on (www or not, app or site).
  const framed =
    open &&
    !prompt &&
    !inApp &&
    !useApp &&
    !timedOut &&
    Boolean(payment.embedUrl) &&
    typeof window !== 'undefined' &&
    payment.embedOrigin === window.location.origin;
  /** This page can show Anbarr Pay's frame: the server named this origin for a recent checkout. */
  const canFrame =
    typeof window !== 'undefined' && Boolean(payment?.embedOrigin) && payment?.embedOrigin === window.location.origin;
  const amount = formatMoney(order.totalSLE, 'SLE');

  const finish = React.useCallback(
    (settled: { paymentMethod: PaymentMethod; paymentStatus: PaymentStatus }) => {
      if (finished.current) return;
      finished.current = true;
      onDone(settled);
    },
    [onDone],
  );

  React.useEffect(() => {
    if (paid) finish({ paymentMethod: payment!.method, paymentStatus: 'paid' });
  }, [paid, payment, finish]);

  // Ask until it settles, and at once when the buyer comes back from their app.
  React.useEffect(() => {
    if (paid || timedOut || (loaded && !open)) return;
    let cancelled = false;
    const ask = async () => {
      if (Date.now() - startedAt.current > GIVE_UP_MS) {
        setTimedOut(true);
        return;
      }
      try {
        const latest = await api.getOrderPayment(order.id);
        if (cancelled) return;
        setPayment(latest.payment);
        setLoaded(true);
      } catch {
        // A dropped check is repeated on the next tick; the payment lands on the order anyway.
      }
    };
    if (!loaded) void ask();
    const timer = window.setInterval(ask, POLL_MS);
    const onReturn = () => {
      if (document.visibilityState === 'visible') void ask();
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [paid, open, loaded, timedOut, order.id]);

  const run = async (what: 'app' | 'page' | 'cash', work: () => Promise<void>, fallback: string) => {
    if (busy) return;
    setBusy(what);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
      // It may have been paid a moment ago; the next look settles it.
      if (err instanceof ApiError && err.code === 'ALREADY_PAID') setLoaded(false);
    } finally {
      setBusy('');
    }
  };

  // A message from the frame is a reason to look now, not proof of payment.
  const checkNow = React.useCallback(() => setLoaded(false), []);
  const leaveFrame = React.useCallback(() => setUseApp(true), []);

  const payHere = () =>
    void run(
      'page',
      async () => {
        setUseApp(false);
        setChanging(false);
        if (open && payment.embedUrl && !timedOut) return;
        const next = (await api.retryOrderPayment(order.id, 'anbarr')).payment;
        startedAt.current = Date.now();
        setTimedOut(false);
        if (next) setPayment(next);
        // A checkout opened before this page could show Anbarr Pay's frame: use Anbarr Pay's page.
        if (next && !next.embedUrl && next.checkoutUrl) window.location.assign(next.checkoutUrl);
      },
      t('The payment could not be started. Please try again.'),
    );

  const sendToApp = (event: React.FormEvent) => {
    event.preventDefault();
    if (!looksLikeANumber(phone)) {
      setPhoneError(t('Enter the phone number of your Anbarr Pay account.'));
      return;
    }
    void run(
      'app',
      async () => {
        const next = await api.askForApproval(order.id, phone.trim());
        rememberDetails(userId, { wallet: phone });
        startedAt.current = Date.now();
        setTimedOut(false);
        setChanging(false);
        setUseApp(true);
        setPayment(next);
      },
      t('The payment could not be started. Please try again.'),
    );
  };

  const openPage = () =>
    void run(
      'page',
      async () => {
        const url =
          (open && payment.checkoutUrl) || (await api.retryOrderPayment(order.id, 'anbarr')).payment?.checkoutUrl;
        if (url) window.location.assign(url);
      },
      t('The payment could not be started. Please try again.'),
    );

  const payInCash = () =>
    void run(
      'cash',
      async () => {
        await api.retryOrderPayment(order.id, 'cash');
        finish({ paymentMethod: 'cash', paymentStatus: 'pending_delivery_inspection' });
      },
      t('Could not switch to cash. Please try again.'),
    );

  // Why the buyer is looking at the form again, when there is a reason.
  const notice = payment?.declined
    ? t('You turned it down in your app. Nothing was charged.')
    : payment && !open && !paid
      ? `${payment.message} ${t('Nothing was charged.')}`
      : timedOut
        ? t('The time to approve it ran out. Nothing was charged.')
        : '';

  const heading = paid
    ? t('Payment received')
    : inApp && !timedOut
      ? t('Approve {amount} in your Anbarr Pay app', { amount })
      : prompt
        ? t('Approve {amount} on your phone', { amount })
        : t('Pay {0} with {1}', { '0': amount, '1': BRAND.name });

  return (
    <div className="space-y-4 px-1 py-3" aria-live="polite">
      <div className="flex items-center gap-3">
        {paid ? <CheckCircle2 className="h-10 w-10 shrink-0 text-[#00875A]" aria-hidden="true" /> : <PaymentMark method="anbarr" />}
        <div className="min-w-0">
          <h3 className="text-base font-extrabold text-[#1A242D] dark:text-slate-100">{heading}</h3>
          <p className="text-xs text-[#5B6874] dark:text-slate-400">{order.trackingNumber}</p>
        </div>
      </div>

      {!loaded && !paid && (
        <p className="flex items-center gap-2 text-xs text-[#5B6874] dark:text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {t('Checking the payment…')}
        </p>
      )}

      {loaded && framed && (
        <AnbarrFrame src={payment!.embedUrl!} onSettled={checkNow} onClose={leaveFrame} />
      )}

      {loaded && inApp && !timedOut && (
        <div className="space-y-3 rounded border border-[#DCE1E5] bg-[#f5faff] p-3 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
          <p className="text-sm text-[#33414D] dark:text-slate-300">
            {t('Open Anbarr Pay on the phone with the number ending {digits}, check the amount and type your PIN. This page updates by itself.', {
              digits: payment!.askedOn!,
            })}
          </p>
          {payment!.appUrl && (
            <a
              href={payment!.appUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-11 w-full items-center justify-center gap-2 rounded text-sm font-bold text-white"
              style={{ backgroundColor: BRAND.color }}
            >
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              {t('Open Anbarr Pay')}
            </a>
          )}
          <p className="flex items-center gap-2 text-xs text-[#5B6874] dark:text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            {t('Waiting for approval…')}
          </p>
          <p className="text-xs text-[#5B6874] dark:text-slate-400">
            {t('Not in your app?')}{' '}
            <button
              type="button"
              onClick={() => setChanging(true)}
              className="cursor-pointer font-bold text-[#0B3B60] underline dark:text-[#38BDF8]"
            >
              {t('Check the number')}
            </button>
          </p>
        </div>
      )}

      {loaded && prompt && (
        <p className="flex items-start gap-2 rounded border border-[#DCE1E5] bg-[#f5faff] p-3 text-sm font-bold text-[#0B3B60] dark:border-[#1E2E3D] dark:bg-[#0E1720] dark:text-[#38BDF8]">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {payment!.instruction || t('Waiting for approval…')}
        </p>
      )}

      {loaded && !paid && !prompt && !framed && (!inApp || timedOut) && (
        <form onSubmit={sendToApp} noValidate className="space-y-3">
          {notice && (
            <p className="rounded border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
              {notice}
            </p>
          )}
          <AnbarrNumberField
            value={phone}
            error={phoneError}
            onChange={(value) => {
              setPhone(value);
              setPhoneError('');
            }}
          />
          <button
            type="submit"
            disabled={Boolean(busy)}
            className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded text-sm font-bold text-white disabled:opacity-60"
            style={{ backgroundColor: BRAND.color }}
          >
            {busy === 'app' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
            {t('Send to my Anbarr Pay app')}
          </button>
        </form>
      )}

      {error && (
        <p className="text-xs font-semibold text-[#B42318] dark:text-red-300" role="alert">
          {error}
        </p>
      )}

      <p className="flex items-start gap-2 text-[11px] text-[#00875A] dark:text-emerald-400">
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {job
            ? t('Protected by DealGuard. The artisan is paid only when the job is done. If it isn’t, you get your money back.')
            : t('Protected by DealGuard. The seller is paid only after you receive your order. If it doesn’t come, you get your money back.')}
        </span>
      </p>

      {/* A prompt on a phone cannot be withdrawn; an unpaid Anbarr Pay checkout can be closed. */}
      {loaded && !paid && !prompt && (
        <div className="flex flex-col gap-2 border-t border-[#DCE1E5] pt-3 dark:border-[#1E2E3D] sm:flex-row">
          {framed ? (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => setUseApp(true)}
              className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded border border-[#DCE1E5] px-3 py-2 text-center text-xs font-bold leading-tight text-[#0B3B60] disabled:opacity-60 dark:border-[#1E2E3D] dark:text-[#38BDF8] sm:flex-1"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {t('Send to my Anbarr Pay app')}
            </button>
          ) : canFrame ? (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={payHere}
              className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded border border-[#DCE1E5] px-3 py-2 text-center text-xs font-bold leading-tight text-[#0B3B60] disabled:opacity-60 dark:border-[#1E2E3D] dark:text-[#38BDF8] sm:flex-1"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {t('Pay with Anbarr Pay')}
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={openPage}
              className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded border border-[#DCE1E5] px-3 py-2 text-center text-xs font-bold leading-tight text-[#0B3B60] disabled:opacity-60 dark:border-[#1E2E3D] dark:text-[#38BDF8] sm:flex-1"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              {t('Pay on Anbarr Pay’s page')}
            </button>
          )}
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={payInCash}
            className="flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded border border-[#DCE1E5] px-3 py-2 text-center text-xs font-bold leading-tight text-[#0B3B60] disabled:opacity-60 dark:border-[#1E2E3D] dark:text-[#38BDF8] sm:flex-1"
          >
            <Wallet className="h-4 w-4" aria-hidden="true" />
            {job ? t('Pay in cash instead') : t('Pay on Delivery instead')}
          </button>
        </div>
      )}
    </div>
  );
};
