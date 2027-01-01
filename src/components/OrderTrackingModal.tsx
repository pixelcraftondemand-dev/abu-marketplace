import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Eye, EyeOff, KeyRound, MapPin, PackageCheck, Phone, Search, Truck, X } from 'lucide-react';
import type { Order, UserProfile } from '../types';
import { api, type RiderLocationSnapshot } from '../services/api';
import { useVisibilityRefresh } from '../hooks/useVisibilityRefresh';
import { SITE_CONTACT } from '../lib/contact';
import { courierEta, formatAge, formatDeliveryWindow, formatMinutes, formatRoad, isStaleFix, scheduleState } from '../lib/liveEta';
import { DELIVERY_HUB_COORDINATES } from '../lib/deliveryLocation';
import { i18nKey, t } from '../lib/i18n';
import { closedReason, orderReached, orderStatusLabel, orderStopped } from '../lib/orderMilestones';
import { isOnlineMethod, isWaitingForPayment, paymentMethodLabel } from '../lib/paymentMethods';
import { formatMoney } from '../lib/westAfrica';
import { CopyCode } from './CopyCode';
import { DeferredView, lazyNamed } from './Deferred';
import { ActionButton, RatingForm, ReasonForm, actionButton } from './FeedbackForms';
import { OnlinePayment } from './OnlinePayment';
import { OrderMilestones } from './OrderMilestones';

// The map library is large; it loads only when a rider is actually on the way.
const LiveTrackingMap = lazyNamed(() => import('./LiveTrackingMap'), 'LiveTrackingMap');

interface OrderTrackingModalProps {
  orders: Order[];
  activeOrder?: Order | null;
  onClose: () => void;
  /** The signed-in buyer, allowed to confirm receipt of their own order. */
  currentUser?: UserProfile | null;
  /** Called when this buyer paid, cancelled, received or reported something here. */
  onOrderChanged?: () => void;
}

/** The stages a parcel moves through, in order. */
const STAGES = [
  { event: 'placed', title: i18nKey('Order Placed') },
  { event: 'packed', title: i18nKey('Packed by Merchant') },
  { event: 'dispatched', title: i18nKey('In Transit via Courier') },
  { event: 'delivered', title: i18nKey('Delivered') },
];

/** Support looks into a delivered order for this long. */
const REPORT_WITHIN_MS = 14 * 24 * 60 * 60 * 1000;

const CARD = 'rounded border border-[#DCE1E5] bg-white p-3.5 text-xs dark:border-[#1E2E3D] dark:bg-[#0F1B26]';
const CARD_TITLE = 'text-sm font-bold text-[#0B3B60] dark:text-[#38BDF8]';
const MUTED = 'text-[#5B6874] dark:text-slate-400';
const ERROR = 'rounded bg-[#ffdad6] p-2 text-xs font-semibold text-[#ba1a1a] dark:bg-red-950/40 dark:text-red-300';

function momentOf(at: string | null | undefined): string | null {
  const date = new Date(at || '');
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** What became of the buyer's money, once an order was cancelled or support gave some back. */
const MoneyBack: React.FC<{ order: Order }> = ({ order }) => {
  if (order.refundPending) return <>{t('Your refund is on its way to your Anbarr Pay wallet.')}</>;
  if (order.refundedSLE) {
    return <>{t('{amount} is back in your Anbarr Pay wallet.', { amount: formatMoney(order.refundedSLE, order.currency) })}</>;
  }
  return order.orderStatus === 'cancelled' ? <>{t('Nothing was charged.')}</> : null;
};

export const OrderTrackingModal: React.FC<OrderTrackingModalProps> = ({
  orders,
  activeOrder,
  onClose,
  currentUser,
  onOrderChanged,
}) => {
  const [searchCode, setSearchCode] = useState(activeOrder?.trackingNumber ?? '');
  const [order, setOrder] = useState<Order | null>(activeOrder ?? orders[0] ?? null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  // Ticks every 30 s so "updated 2 min ago" and the on-schedule badge stay true while open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  /** Re-reads the open order, so the screen shows what was just written or just happened. */
  const code = order?.trackingNumber;
  const refresh = useCallback(async () => {
    if (!code) return;
    const fresh = await api.getOrder(code);
    if (fresh) setOrder((current) => (current?.trackingNumber === code ? fresh : current));
  }, [code]);

  // The list this opened from carries no timeline; the tracker's own read does.
  const needsDetail = Boolean(order && !order.timeline);
  useEffect(() => {
    if (needsDetail) void refresh();
  }, [needsDetail, refresh]);
  const moving = Boolean(order && ['placed', 'packed', 'in_transit', 'disputed'].includes(order.orderStatus));
  useVisibilityRefresh(
    useCallback(() => (moving ? refresh() : undefined), [moving, refresh]),
    30_000,
  );

  const changed = async () => {
    await refresh();
    onOrderChanged?.();
  };

  const trackCode = async (typed: string) => {
    // A pasted number may carry spaces or a "Tracking #:" label; keep only the code.
    const query = typed.toUpperCase().match(/ABU-[A-Z]{2}-[A-Z0-9]{4}-[A-Z0-9]{4}/)?.[0] ?? typed.trim().toUpperCase();
    if (!query) return;
    setSearchError('');
    const known = orders.find((candidate) => candidate.trackingNumber.toUpperCase() === query);
    if (known) {
      setOrder(known);
      return;
    }
    setIsSearching(true);
    const found = await api.getOrder(query);
    if (found) setOrder(found);
    else setSearchError(t('No active shipment found with tracking code: {query}', { query }));
    setIsSearching(false);
  };

  /** Pastes the copied tracking number and tracks it straight away. */
  const pasteAndTrack = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        setSearchCode(text.toUpperCase());
        await trackCode(text);
        return;
      }
    } catch {
      // the browser would not share the clipboard: the box takes a normal paste
    }
    setSearchError(t('Press and hold in the box, choose Paste, then Track.'));
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/75 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div
        className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-2xl w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden max-h-[92svh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between shrink-0">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <PackageCheck className="w-5 h-5 text-[#8df7c1]" aria-hidden="true" />
            {t('Track order')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label={t('Close order tracker')}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="shrink-0 p-3 sm:p-4 bg-[#F4F6F8] border-b border-[#DCE1E5] dark:border-[#1E2E3D] dark:bg-[#0E1720]">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void trackCode(searchCode);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <input
                type="text"
                value={searchCode}
                onChange={(e) => setSearchCode(e.target.value.toUpperCase())}
                onPaste={(e) => {
                  // Pasting a tracking number tracks it at once: no extra tap needed.
                  const pasted = e.clipboardData.getData('text');
                  if (!pasted.trim()) return;
                  e.preventDefault();
                  setSearchCode(pasted.trim().toUpperCase());
                  void trackCode(pasted);
                }}
                placeholder={t('Enter tracking number (e.g. ABU-SL-7KQ4-M9TX)')}
                aria-label={t('Tracking number')}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                className="w-full h-11 pl-3 pr-20 bg-white border border-[#DCE1E5] rounded-lg text-sm font-mono slashed-zero font-medium focus:border-[#0B3B60] dark:bg-[#0E1C29] dark:border-[#2A3E50] dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void pasteAndTrack()}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 px-2.5 rounded-md bg-[#E9F0F7] text-[#0B3B60] text-xs font-bold hover:bg-[#d9e6f2] dark:bg-[#132536] dark:text-[#8df7c1] cursor-pointer"
              >
                {t('Paste')}
              </button>
            </div>
            <button
              type="submit"
              disabled={isSearching}
              className="bg-[#00875A] hover:bg-[#00704A] disabled:opacity-50 text-white px-4 h-11 rounded-lg text-sm font-bold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSearching ? t('Searching...') : t('Track')}</span>
            </button>
          </form>

          {searchError && (
            <p role="alert" className={`mt-2 ${ERROR}`}>
              {searchError}
            </p>
          )}

          {orders.length > 1 && (
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto text-[11px]">
              <span className={`shrink-0 font-semibold ${MUTED}`}>{t('Your orders:')}</span>
              {orders.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  onClick={() => {
                    setOrder(candidate);
                    setSearchCode(candidate.trackingNumber);
                    setSearchError('');
                  }}
                  className={`shrink-0 cursor-pointer rounded border px-2 py-1 font-mono slashed-zero transition-colors ${
                    order?.trackingNumber === candidate.trackingNumber
                      ? 'border-[#0B3B60] bg-[#0B3B60] text-white'
                      : 'border-[#DCE1E5] bg-white text-[#0B3B60] hover:border-[#0B3B60] dark:border-[#2A3E50] dark:bg-[#0E1C29] dark:text-slate-200'
                  }`}
                >
                  {candidate.trackingNumber}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {order ? (
            // Everything about one order lives in here, so a different order starts clean.
            <TrackedOrder
              key={order.id}
              order={order}
              now={now}
              currentUser={currentUser}
              onChanged={changed}
            />
          ) : (
            <div className="text-center py-10 px-4">
              <PackageCheck className="w-10 h-10 text-[#71787f] mx-auto mb-3 opacity-40" aria-hidden="true" />
              <h3 className="font-bold text-sm">{t('Track a shipment')}</h3>
              <p className={`text-xs mt-1 max-w-sm mx-auto ${MUTED}`}>
                {t('Enter the tracking number from your order receipt to see where the parcel is. Your tracking number was shown on the confirmation screen and emailed to you if you gave an address.')}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const TrackedOrder: React.FC<{
  order: Order;
  now: number;
  currentUser?: UserProfile | null;
  onChanged: () => Promise<void>;
}> = ({ order, now, currentUser, onChanged }) => {
  // Only the buyer's own view of an order names who it is for.
  const mine = Boolean(currentUser && order.recipientName);
  const reached = orderReached(order);
  const stopped = orderStopped(order);
  const status = order.orderStatus;
  const underWay = !stopped && reached < 3;
  const delivered = status === 'delivered' || status === 'completed';
  const unpaid = isWaitingForPayment(order);

  const event = (name: string) => order.timeline?.find((item) => item.status === name);
  const deliveredOn = momentOf(event('delivered')?.at ?? order.deliveredAt);
  const canReport =
    mine &&
    !stopped &&
    !unpaid &&
    (reached === 1 ||
      reached === 2 ||
      (delivered && !(Date.now() - Date.parse(order.deliveredAt || '') > REPORT_WITHIN_MS)));
  const late = underWay && !unpaid && scheduleState(order.eta, now) === 'late';
  // The parcel has not arrived and its promised delivery time is over: the buyer can take the money back.
  const refundOpen = Boolean(order.refundOpensAt && now >= Date.parse(order.refundOpensAt));

  return (
    <>
      <OrderMilestones order={order} />

      <div className="flex flex-wrap items-start justify-between gap-3 rounded border border-[#c1c8cf] bg-[#eaf5ff] p-3.5 text-xs dark:border-[#1E2E3D] dark:bg-[#0E1C29]">
        <div className="min-w-0">
          <CopyCode
            code={order.trackingNumber}
            className="text-base font-extrabold text-[#002541] hover:text-[#00875A] dark:text-slate-100"
          />
          <p className={`mt-0.5 ${MUTED}`}>
            {t('Destination:')}{' '}
            <strong className="text-[#002541] dark:text-slate-200">{order.destination?.name}</strong>
          </p>
        </div>
        <div className="sm:text-right">
          <span
            className={`inline-block rounded px-2.5 py-0.5 text-[11px] font-bold text-white ${
              status === 'cancelled' || status === 'refunded'
                ? 'bg-[#71787f]'
                : status === 'disputed'
                  ? 'bg-amber-700'
                  : delivered
                    ? 'bg-[#0B3B60]'
                    : 'bg-[#00875A]'
            }`}
          >
            {orderStatusLabel(order)}
          </span>
          {delivered && deliveredOn && (
            <p className={`mt-1 ${MUTED}`}>
              {t('Delivered on')} <strong className="text-[#1A242D] dark:text-slate-200">{deliveredOn}</strong>
            </p>
          )}
          {underWay && !unpaid && (
            <p className={`mt-1 ${MUTED}`}>
              {t('Expected')}{' '}
              <strong className="text-[#1A242D] dark:text-slate-200">
                {order.eta ? formatDeliveryWindow(order.eta, now) : t(order.estimatedDelivery)}
              </strong>
            </p>
          )}
        </div>
      </div>

      {late && (
        <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
          {t('This is later than promised. Call the rider or ABU support if you need an update.')}
        </p>
      )}

      {/* What the buyer needs to know about an order that stopped, or money that came back. */}
      {(stopped || Boolean(order.refundedSLE) || order.refundPending) && (
        <div
          role="status"
          className="space-y-1 rounded border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
        >
          {status === 'disputed' && (
            <p>{t('This order is under dispute. ABU support will review the report and contact the buyer and vendor.')}</p>
          )}
          {order.cancelReason && <p>{closedReason(order.cancelReason)}</p>}
          {mine && (
            <p>
              <MoneyBack order={order} />
            </p>
          )}
        </div>
      )}

      {/* Paid online: the buyer can finish a payment they left, or see it arrived. */}
      {mine && unpaid && (
        <div className="rounded border border-[#DCE1E5] px-3 dark:border-[#1E2E3D]">
          <OnlinePayment
            order={order}
            initialPayment={null}
            payerPhone={order.phone}
            userId={currentUser?.id}
            onDone={() => void onChanged()}
          />
        </div>
      )}
      {!unpaid && isOnlineMethod(order.paymentMethod) && order.paymentStatus === 'paid' && !stopped && (
        <p className="flex items-center gap-1.5 text-xs font-bold text-[#00875A] dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          {t('Paid with {method}', { method: paymentMethodLabel(order.paymentMethod) })}
        </p>
      )}

      {mine && order.paymentHeld && !delivered && status !== 'disputed' && <DeliveryKey orderId={order.id} />}

      <Handover order={order} mine={mine} onChanged={onChanged} />

      {mine && delivered && <RateOrder orderId={order.id} />}

      <CourierMap order={order} now={now} signedIn={Boolean(currentUser)} />

      <ol className="space-y-3 pl-1">
        {STAGES.slice(0, stopped ? reached + 1 : STAGES.length).map((stage, index) => {
          const done = index <= reached;
          const at = done ? momentOf(event(stage.event)?.at ?? (index === 3 ? order.deliveredAt : null)) : null;
          return (
            <li key={stage.event} className="flex items-start gap-3">
              <span
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                  done ? 'bg-[#00875A] text-white' : 'bg-slate-200 text-[#71787f] dark:bg-[#1E2E3D] dark:text-slate-400'
                }`}
              >
                {done ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Clock className="h-3.5 w-3.5" aria-hidden="true" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline justify-between gap-2">
                  <span className={`text-xs font-bold ${done ? '' : MUTED}`}>{t(stage.title)}</span>
                  <span className={`shrink-0 text-[11px] tabular-nums ${MUTED}`}>{at ?? (done ? '' : t('Pending'))}</span>
                </p>
                {done && index > 0 && event(stage.event)?.message && (
                  <p className={`mt-0.5 text-[11px] ${MUTED}`}>{event(stage.event)!.message}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <div className={`${CARD} space-y-1.5`}>
        {mine && (
          <p>
            <span className={MUTED}>{t('Recipient:')}</span> {order.recipientName}, {order.phone}
            <br />
            {order.streetAddress}
            {order.landmark && ` (${order.landmark})`}
          </p>
        )}
        {order.riderName && (
          <p className="flex flex-wrap items-center gap-1.5">
            <Truck className="w-3.5 h-3.5 text-[#00875A]" aria-hidden="true" />
            <span className={MUTED}>{t('Rider:')}</span> {order.riderName}
            {order.riderPhone && (
              <a href={`tel:${order.riderPhone.replace(/[^\d+]/g, '')}`} className="font-bold text-[#0B3B60] underline dark:text-[#38BDF8]">
                {order.riderPhone}
              </a>
            )}
          </p>
        )}
        <a href={`tel:${SITE_CONTACT.phoneE164}`} className="inline-flex items-center gap-1.5 font-semibold text-[#0B3B60] hover:underline dark:text-[#38BDF8]">
          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
          {t('Support line:')} {SITE_CONTACT.phoneDisplay}
        </a>
      </div>

      {mine && status === 'placed' && !refundOpen && <CancelOrder order={order} onChanged={onChanged} />}
      {mine && order.refundOpensAt && (status !== 'placed' || refundOpen) && status !== 'disputed' && (
        <RefundUndelivered order={order} open={refundOpen} onChanged={onChanged} />
      )}
      {canReport && <ReportProblem orderId={order.id} onChanged={onChanged} />}
    </>
  );
};

/** The handover key, fetched only when asked for: it is what pays the seller. */
const DeliveryKey: React.FC<{ orderId: string }> = ({ orderId }) => {
  const [key, setKey] = useState('');
  const [shown, setShown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const show = async () => {
    if (key) {
      setShown(true);
      return;
    }
    setLoading(true);
    setError('');
    try {
      setKey((await api.getBuyerDeliveryKey(orderId)).deliveryKey);
      setShown(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not load your delivery key'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={CARD}>
      <h3 className={`flex items-center gap-1.5 ${CARD_TITLE}`}>
        <KeyRound className="h-4 w-4" aria-hidden="true" />
        {t('Your delivery key')}
      </h3>
      <p className={`mt-1 ${MUTED}`}>
        {t('Give this key to the rider or seller only when you have your parcel. DealGuard then pays the seller.')}
      </p>
      {shown && key ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span
            aria-label={t('Delivery key')}
            className="rounded bg-[#F4F6F8] px-3 py-1.5 font-mono slashed-zero text-xl font-black tracking-[0.35em] text-[#0B3B60] dark:bg-[#15222E] dark:text-[#8df7c1]"
          >
            {key}
          </span>
          <button
            type="button"
            onClick={() => setShown(false)}
            className="flex h-9 cursor-pointer items-center gap-1 font-bold text-[#0B3B60] hover:underline dark:text-[#38BDF8]"
          >
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            {t('Hide')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void show()}
          disabled={loading}
          className="mt-2 flex h-10 cursor-pointer items-center gap-1.5 rounded bg-[#0B3B60] px-3 font-bold text-white transition-colors hover:bg-[#002541] disabled:opacity-50"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          {loading ? t('Loading key…') : t('Show my delivery key')}
        </button>
      )}
      {error && (
        <p role="alert" className={`mt-2 ${ERROR}`}>
          {error}
        </p>
      )}
    </div>
  );
};

/**
 * The handover. The buyer says the parcel arrived, which pays the seller at once. Anyone else
 * only reads that it was delivered: a rider closes the delivery on their own screen.
 */
const Handover: React.FC<{
  order: Order;
  mine: boolean;
  onChanged: () => Promise<void>;
}> = ({ order, mine, onChanged }) => {
  const status = order.orderStatus;
  const delivered = status === 'delivered' || status === 'completed';
  const onItsWay = status === 'packed' || status === 'in_transit';
  // The seller or rider closed it; the buyer agreeing pays the seller without waiting.
  const toAgree = status === 'delivered' && order.paymentHeld && order.deliveryConfirmedBy !== 'customer';

  if (!delivered && !(mine && onItsWay)) return null;
  return (
    <div className="space-y-2">
      {delivered && (
        <div className="rounded border border-[#00875A]/35 bg-[#EEFCF4] p-3.5 text-xs text-[#00704A] dark:bg-emerald-500/10 dark:text-emerald-300">
          <p className="flex items-center gap-1.5 font-bold">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            {t('Delivery confirmed')}
          </p>
          <p className="mt-1">
            {order.deliveryConfirmedBy === 'rider'
              ? t('Confirmed by the rider{0}.', { '0': order.riderName ? ` (${order.riderName})` : '' })
              : order.deliveryConfirmedBy === 'merchant'
                ? t('Confirmed by the merchant.')
                : t('Confirmed by the buyer.')}
          </p>
        </div>
      )}
      {mine && (onItsWay || toAgree) && (
        <ActionButton
          label={t('I received this order')}
          tone="green"
          question={order.paymentHeld ? t('This pays the seller now. Confirm only when the parcel is in your hands.') : undefined}
          fallback={t('Could not confirm the delivery')}
          onPress={async () => {
            await api.confirmOrderDelivery(order.id);
            await onChanged();
          }}
        />
      )}
    </div>
  );
};

/** The buyer's stars for the store and each item. The server keeps one rating per order. */
const RateOrder: React.FC<{ orderId: string }> = ({ orderId }) => {
  const [saved, setSaved] = useState(false);
  return (
    <div className={`${CARD} space-y-2`}>
      <h3 className={CARD_TITLE}>{t('Rate this order')}</h3>
      {saved ? (
        <p role="status" className="font-semibold text-[#00704A] dark:text-[#8df7c1]">
          {t('Thanks! Your review now shows on the store and on each item you bought.')}
        </p>
      ) : (
        <RatingForm
          note={t('How was the item and the delivery? Your stars and comment show on each item in this order and on the store, without your name.')}
          onSubmit={async (rating, comment) => {
            await api.rateOrder(orderId, rating, comment);
            setSaved(true);
          }}
        />
      )}
    </div>
  );
};

const CancelOrder: React.FC<{ order: Order; onChanged: () => Promise<void> }> = ({ order, onChanged }) => (
  <div className={`${CARD} space-y-2`}>
    <p className={MUTED}>{t('You can cancel until the seller starts preparing your order.')}</p>
    <ActionButton
      label={t('Cancel order')}
      tone="red"
      question={t('Cancel this order? Any payment held by DealGuard is refunded to you.')}
      fallback={t('Could not cancel the order.')}
      onPress={async () => {
        await api.cancelOrder(order.id);
        await onChanged();
      }}
    />
  </div>
);

/** Money back for a parcel that has not arrived: shown from the start, usable once its promised time is over. */
const RefundUndelivered: React.FC<{ order: Order; open: boolean; onChanged: () => Promise<void> }> = ({ order, open, onChanged }) => (
  <div className={`${CARD} space-y-2`}>
    {open ? (
      <>
        <p className={MUTED}>{t('Your parcel has not arrived yet. You can cancel the order and get back everything DealGuard is holding.')}</p>
        <ActionButton
          label={t('Request refund')}
          tone="red"
          question={t('Get your money back? The order is cancelled and the seller is told not to deliver it. Do this only if you do not have your parcel.')}
          fallback={t('Could not request the refund.')}
          onPress={async () => {
            await api.refundUndeliveredOrder(order.id);
            await onChanged();
          }}
        />
      </>
    ) : (
      <p className={MUTED}>
        {t('If your parcel has not arrived by {time}, you can get your money back here.', { time: momentOf(order.refundOpensAt) ?? '' })}
      </p>
    )}
  </div>
);

const ReportProblem: React.FC<{ orderId: string; onChanged: () => Promise<void> }> = ({ orderId, onChanged }) => {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div className={CARD}>
        <ReasonForm
          label={t('What went wrong?')}
          placeholder={t('e.g. The parcel arrived damaged and the rider had already left.')}
          submitLabel={t('Submit report')}
          minimum={{ length: 10, message: t('Tell us what went wrong in at least 10 characters') }}
          fallback={t('Could not report the problem')}
          onSubmit={async (reason) => {
            await api.reportOrderProblem(orderId, reason);
            await onChanged();
          }}
          onCancel={() => setOpen(false)}
        />
      </div>
    );
  }
  return (
    <div className={`${CARD} space-y-2`}>
      <p className={MUTED}>
        {t('Missing parcel, wrong item or damage? Report it and ABU support will step in before the vendor is paid.')}
      </p>
      <button type="button" onClick={() => setOpen(true)} className={actionButton('red')}>
        {t('Report a problem')}
      </button>
    </div>
  );
};

/** How often the map looks for the rider's next place. */
const MAP_LOOK_MS = 5_000;

/** Where the rider is, while there is a rider on the road (and, after, where it was handed over). */
const CourierMap: React.FC<{ order: Order; now: number; signedIn: boolean }> = ({ order, now, signedIn }) => {
  const [track, setTrack] = useState<RiderLocationSnapshot | null>(null);
  // The buyer's own place stays in this page: it is never sent to ABU, the seller or the rider.
  const [myPlace, setMyPlace] = useState<{ lat: number; lon: number } | null>(null);
  const [placeState, setPlaceState] = useState<'idle' | 'looking' | 'failed'>('idle');
  const live = order.orderStatus === 'in_transit';
  const past = order.orderStatus === 'delivered';

  useEffect(() => {
    if (!signedIn || (!live && !past)) return;
    let cancelled = false;
    let busy = false;
    let last: string | undefined;
    const load = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      // A courier's last position is a nicety: a failed read keeps the one already shown.
      const fresh = await api.getRiderLocation(order.id, last).catch(() => null);
      busy = false;
      if (cancelled || !fresh) return;
      const since = last;
      last = fresh.latest?.timestamp ?? last;
      setTrack((before) => ({ ...fresh, history: [...((since && before?.history) || []), ...fresh.history].slice(-300) }));
    };
    void load();
    const timer = live ? window.setInterval(() => void load(), MAP_LOOK_MS) : 0;
    const onShow = () => void load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [signedIn, live, past, order.id]);

  const latest = track?.latest;
  if (!live && !(past && latest)) return null;

  const stale = latest ? isStaleFix(latest.timestamp, now) : false;
  const eta = latest && live ? courierEta(latest, myPlace ?? order.destination?.id) : null;
  const showMyPlace = () => {
    setPlaceState('looking');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setMyPlace({ lat: coords.latitude, lon: coords.longitude });
        setPlaceState('idle');
      },
      () => setPlaceState('failed'),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  };
  return (
    <div className="overflow-hidden rounded border border-[#DCE1E5] text-xs dark:border-[#1E2E3D]">
      <p className="flex items-center gap-1.5 bg-[#F4F6F8] px-3 py-2 font-semibold text-[#0B3B60] dark:bg-[#0E1720] dark:text-[#38BDF8]">
        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
        {t('Live courier map ·')} {order.destination?.name}
      </p>
      {!signedIn ? (
        <p className={`px-3 py-3 ${MUTED}`}>{t('Sign in with the account that placed this order to follow the courier live.')}</p>
      ) : !latest ? (
        <p className={`px-3 py-3 ${MUTED}`}>
          {t('Waiting for the courier to share a location. The map appears as soon as their phone sends the first fix.')}
        </p>
      ) : (
        <>
          <DeferredView card>
            <LiveTrackingMap
              positions={track!.history.length > 0 ? track!.history : [latest]}
              riderName={track!.riderName || order.riderName}
              destination={myPlace ?? DELIVERY_HUB_COORDINATES[order.destination?.id ?? ''] ?? null}
              live={live && !stale}
            />
          </DeferredView>
          {eta && !stale && (
            <p className="px-3 pt-2 text-sm font-bold text-[#0B3B60] dark:text-[#38BDF8]" aria-live="polite">
              {eta.arriving
                ? myPlace
                  ? t('Your rider is almost with you. Keep your delivery key ready.')
                  : t('Your courier is in your area now. Keep your phone close.')
                : myPlace
                ? t('{distance} from you · arriving in roughly {min}–{max}', {
                    distance: formatRoad(eta.roadKm),
                    min: formatMinutes(eta.minutes!.min),
                    max: formatMinutes(eta.minutes!.max),
                  })
                : t('About {roadKm} km from {name} · arriving in roughly {2}–{3}', {
                    roadKm: eta.roadKm,
                    name: order.destination.name,
                    '2': formatMinutes(eta.minutes!.min),
                    '3': formatMinutes(eta.minutes!.max),
                  })}
            </p>
          )}
          {live && !myPlace && 'geolocation' in navigator && (
            <div className="space-y-1 px-3 pt-2">
              <button type="button" onClick={showMyPlace} disabled={placeState === 'looking'} className={actionButton('quiet')}>
                {placeState === 'looking' ? t('Finding you…') : t('Show how far the rider is from me')}
              </button>
              {placeState === 'failed' && (
                <p className={MUTED} role="alert">{t('Your phone did not share where you are. Turn on location and try again.')}</p>
              )}
            </div>
          )}
          {live && stale && (
            <p className="px-3 pt-2 font-semibold text-amber-700 dark:text-amber-300">
              {t('The courier\'s phone has not reported for a while (weak signal or data is common on the road). The pin shows where they were last seen.')}
            </p>
          )}
          <p className={`px-3 py-1.5 text-[11px] ${MUTED}`}>
            {t('Last seen')} {formatAge(latest.timestamp, now)}
          </p>
        </>
      )}
    </div>
  );
};
