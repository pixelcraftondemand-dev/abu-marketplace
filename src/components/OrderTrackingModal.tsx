import React, { Suspense, lazy, useEffect, useState } from 'react';
import { 
  X, 
  Search, 
  PackageCheck, 
  CheckCircle2, 
  Clock, 
  ShieldCheck,
  Truck,
  MapPin,
  Star,
  KeyRound,
  Eye,
  EyeOff
} from 'lucide-react';
import { Order, UserProfile } from '../types';
import { api, type RiderLocationSnapshot } from '../services/api';
import { SITE_CONTACT } from '../lib/contact';
// The map library is large; it loads only when a rider is actually on the way.
const LiveTrackingMap = lazy(() => import('./LiveTrackingMap'));
import {
  courierEta,
  formatAge,
  formatDeliveryWindow,
  formatMinutes,
  isStaleFix,
  scheduleState,
} from '../lib/liveEta';
import { i18nKey, t } from '../lib/i18n';
import { isOnlineMethod, isWaitingForPayment, paymentMethodLabel } from '../lib/paymentMethods';
import { OnlinePayment } from './OnlinePayment';
import { CopyCode } from './CopyCode';
import { OrderMilestones } from './OrderMilestones';

interface OrderTrackingModalProps {
  orders: Order[];
  activeOrder?: Order | null;
  onClose: () => void;
  /** The signed-in buyer, allowed to confirm receipt of their own order. */
  currentUser?: UserProfile | null;
  /** Opens the courier's run queue for riders who reach the tracker. */
  onOpenRiderQueue?: () => void;
}

/** The fulfilment stages, in order, as the order status moves through them. */
const STAGES: Array<{ status: Order['orderStatus']; title: string }> = [
  { status: 'placed', title: i18nKey('Order Placed') },
  { status: 'packed', title: i18nKey('Packed by Merchant') },
  { status: 'in_transit', title: i18nKey('In Transit via Courier') },
  { status: 'delivered', title: i18nKey('Delivered') },
];

/** When the rider's last GPS fix was sent, in the buyer's local time. */
function formatFixTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

const STATUS_LABELS: Record<Order['orderStatus'], string> = {
  placed: i18nKey('Order placed'),
  packed: i18nKey('Packed'),
  in_transit: i18nKey('In Transit'),
  delivered: i18nKey('Delivered'),
};

export const OrderTrackingModal: React.FC<OrderTrackingModalProps> = ({
  orders,
  activeOrder,
  onClose,
  currentUser,
  onOpenRiderQueue,
}) => {
  const [searchCode, setSearchCode] = useState(activeOrder ? activeOrder.trackingNumber : '');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(
    activeOrder || (orders.length > 0 ? orders[0] : null)
  );

  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [showRiderForm, setShowRiderForm] = useState(false);
  const [riderPhone, setRiderPhone] = useState('');
  const [rating, setRating] = useState(0);
  const [ratingComment, setRatingComment] = useState('');
  const [isRating, setIsRating] = useState(false);
  const [ratingError, setRatingError] = useState('');
  const [ratingMessage, setRatingMessage] = useState('');
  const [riderTrack, setRiderTrack] = useState<RiderLocationSnapshot | null>(null);
  const [liveTrackingError, setLiveTrackingError] = useState('');
  // Ticks every 30 s so "updated 2 min ago" and the on-schedule badge stay true while open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelMessage, setCancelMessage] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [reportReason, setReportReason] = useState('');
  const [isReporting, setIsReporting] = useState(false);
  const [reportError, setReportError] = useState('');
  const [reportDone, setReportDone] = useState(false);
  const [buyerKey, setBuyerKey] = useState<string | null>(null);
  const [isKeyVisible, setIsKeyVisible] = useState(false);
  const [isKeyLoading, setIsKeyLoading] = useState(false);
  const [keyError, setKeyError] = useState('');

  // A different order starts with an empty rating form; the saved rating lives on the
  // store, not in this dialog.
  useEffect(() => {
    setRating(0);
    setRatingComment('');
    setRatingError('');
    setRatingMessage('');
    setIsReportOpen(false);
    setReportReason('');
    setReportError('');
    setReportDone(false);
    setBuyerKey(null);
    setIsKeyVisible(false);
    setKeyError('');
  }, [selectedOrder?.id]);

  // A different order starts with no courier on the map.
  useEffect(() => {
    setRiderTrack(null);
    setLiveTrackingError('');
  }, [selectedOrder?.id]);

  // Follow the courier while the parcel is on the road. Once it is delivered the polling
  // stops, but the last recorded fix is fetched once so the buyer can still see where it
  // was handed over.
  useEffect(() => {
    if (!currentUser || !selectedOrder?.id) return;
    const status = selectedOrder.orderStatus;
    const live = status === 'in_transit';
    if (!live && status !== 'delivered') return;
    let cancelled = false;
    const load = async () => {
      try {
        const snapshot = await api.getRiderLocation(selectedOrder.id);
        if (cancelled) return;
        setRiderTrack(snapshot);
        setLiveTrackingError('');
      } catch (err) {
        if (cancelled) return;
        setLiveTrackingError(err instanceof Error ? err.message : t('Could not load the courier map'));
      }
    };
    void load();
    if (!live) {
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setInterval(() => void load(), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [currentUser, selectedOrder?.id, selectedOrder?.orderStatus]);

  /** Re-reads the open order so the tracker shows the status that was just written. */
  const refreshSelectedOrder = async (trackingNumber: string) => {
    const fresh = await api.getOrder(trackingNumber);
    if (fresh) setSelectedOrder(fresh);
  };

  const handleConfirmReceipt = async () => {
    if (!selectedOrder) return;
    setIsConfirming(true);
    setConfirmError('');
    try {
      await api.confirmOrderDelivery(selectedOrder.id);
      await refreshSelectedOrder(selectedOrder.trackingNumber);
    } catch (error) {
      setConfirmError(error instanceof Error ? error.message : t('Could not confirm the delivery'));
    } finally {
      setIsConfirming(false);
    }
  };

  const handleRiderConfirm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;
    setIsConfirming(true);
    setConfirmError('');
    try {
      await api.confirmRiderDelivery(selectedOrder.id, riderPhone.trim());
      await refreshSelectedOrder(selectedOrder.trackingNumber);
      setShowRiderForm(false);
    } catch (error) {
      setConfirmError(error instanceof Error ? error.message : t('Could not confirm the handover'));
    } finally {
      setIsConfirming(false);
    }
  };

  /** Reveals the key on demand; it is not fetched until the buyer asks for it. */
  const handleShowDeliveryKey = async () => {
    if (!selectedOrder) return;
    if (buyerKey) {
      setIsKeyVisible(true);
      return;
    }
    setIsKeyLoading(true);
    setKeyError('');
    try {
      const { deliveryKey } = await api.getBuyerDeliveryKey(selectedOrder.id);
      setBuyerKey(deliveryKey);
      setIsKeyVisible(true);
    } catch (error) {
      setKeyError(error instanceof Error ? error.message : t('Could not load your delivery key'));
    } finally {
      setIsKeyLoading(false);
    }
  };

  /** Opens a dispute when the parcel never arrived or arrived wrong. */
  /** DealGuard decides on the server; a refusal comes back with the reason to show. */
  const handleCancelOrder = async () => {
    if (!displayOrder || isCancelling) return;
    if (!window.confirm(t('Cancel this order? Any payment held by DealGuard is refunded to you.'))) return;
    setIsCancelling(true);
    setCancelError('');
    try {
      const result = await api.cancelOrder(displayOrder.id);
      setCancelMessage(result.message);
      setSelectedOrder({ ...displayOrder, orderStatus: 'cancelled' as Order['orderStatus'] });
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : t('Could not cancel the order.'));
    } finally {
      setIsCancelling(false);
    }
  };

  const handleReportProblem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedOrder) return;
    if (reportReason.trim().length < 10) {
      setReportError(t('Tell us what went wrong in at least 10 characters'));
      return;
    }
    setIsReporting(true);
    setReportError('');
    try {
      await api.reportOrderProblem(selectedOrder.id, reportReason.trim());
      setReportDone(true);
      setIsReportOpen(false);
      setReportReason('');
      await refreshSelectedOrder(selectedOrder.trackingNumber);
    } catch (error) {
      setReportError(error instanceof Error ? error.message : t('Could not report the problem'));
    } finally {
      setIsReporting(false);
    }
  };

  /** Sends the buyer's stars to the server, which averages them onto the store page. */
  const handleSubmitRating = async () => {
    if (!selectedOrder || rating < 1) return;
    setIsRating(true);
    setRatingError('');
    try {
      await api.rateOrder(selectedOrder.id, rating, ratingComment.trim());
      setRatingMessage(t('Thanks! Your review now shows on the store and on each item you bought.'));
    } catch (error) {
      setRatingError(error instanceof Error ? error.message : t('Could not save your rating'));
    } finally {
      setIsRating(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await trackCode(searchCode);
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

  const trackCode = async (code: string) => {
    // A pasted number may carry spaces or a "Tracking #:" label; keep only the code.
    const query = (code.toUpperCase().match(/ABU-[A-Z]{2}-[A-Z0-9]{4}-[A-Z0-9]{4}/)?.[0] ?? code.trim().toUpperCase());
    if (!query) return;
    
    setSearchError('');
    setIsSearching(true);

    // Check local memory first
    const match = orders.find((o) => o.trackingNumber.toUpperCase().includes(query));
    if (match) {
      setSelectedOrder(match);
      setIsSearching(false);
      return;
    }

    // Query backend API
    const remoteOrder = await api.getOrder(query);
    if (remoteOrder) {
      setSelectedOrder(remoteOrder);
    } else {
      setSearchError(t('No active shipment found with tracking code: {query}', { query }));
    }
    setIsSearching(false);
  };

  // The tracker reflects the order's real status. It never invents a sample shipment or
  // marks a milestone complete before the merchant or courier has actually reached it.
  const displayOrder = selectedOrder;
  const stageIndex = displayOrder
    ? Math.max(0, STAGES.findIndex((stage) => stage.status === displayOrder.orderStatus))
    : -1;

  // A stage's timestamp comes from the recorded milestone, not from the status alone, so
  // the buyer sees when the merchant actually packed and dispatched the parcel.
  const milestone = (status: string) =>
    displayOrder?.timeline?.find((item) => item.status === status) || null;
  const when = (status: string): string | null => {
    const at = milestone(status)?.at;
    return at
      ? new Date(at).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : null;
  };

  const steps = displayOrder
    ? STAGES.map((stage, index) => ({
        title: t(stage.title),
        desc:
          stage.status === 'placed'
            ? t('Payment method: {method}', { method: paymentMethodLabel(displayOrder.paymentMethod) })
            : stage.status === 'packed'
              ? milestone('packed')?.message || t('Preparing at {hub}', { hub: displayOrder.destination.hubName })
              : stage.status === 'in_transit'
                ? milestone('dispatched')?.message ||
                  t('Courier has collected the parcel for the provincial run')
                : t('Handed to the recipient at {address}', { address: displayOrder.streetAddress }),
        time:
          stage.status === 'placed'
            ? when('placed') ||
              (Number.isNaN(Date.parse(displayOrder.placedAt || ''))
                ? displayOrder.placedAt || t('Placed')
                : new Date(displayOrder.placedAt).toLocaleDateString())
            : stage.status === 'delivered'
              ? when('delivered') ||
                (displayOrder.orderStatus === 'delivered' ? t('Delivered') : t(displayOrder.estimatedDelivery))
              : (index <= stageIndex ? when(stage.status === 'in_transit' ? 'dispatched' : stage.status) : null) ||
                (index <= stageIndex ? t('Reached') : t('Pending')),
        completed: index <= stageIndex,
      }))
    : [];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/75 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div 
        className="relative bg-white dark:bg-[#111D27] text-[#1A242D] dark:text-[#F1F5F9] rounded-t-2xl sm:rounded-lg shadow-2xl max-w-2xl w-full border border-[#DCE1E5] dark:border-[#1E2E3D] overflow-hidden max-h-[92svh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0B3B60] dark:bg-[#002541] text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <PackageCheck className="w-5 h-5 text-[#8df7c1]" />
            <div>
              <h2 className="font-bold text-sm sm:text-base">
                {t('Fulfillment & Package Tracker')}
              </h2>
              <p className="text-[11px] text-[#cce6fe]">
                {t('Live logistics tracking across Sierra Leone nodes')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-white/10 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
            aria-label={t('Close order tracker')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search / Select Order */}
        <div className="p-4 bg-[#F4F6F8] border-b border-[#DCE1E5]">
          <form onSubmit={handleSearch} className="flex gap-2">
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
                onClick={pasteAndTrack}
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
              <Search className="w-3.5 h-3.5" />
              <span>{isSearching ? t('Searching...') : t('Track')}</span>
            </button>
          </form>

          {searchError && (
            <div className="mt-2 text-xs text-[#ba1a1a] bg-[#ffdad6] p-2 rounded font-semibold">
              {searchError}
            </div>
          )}

          {/* Quick list of past orders */}
          {orders.length > 0 && (
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto text-[11px]">
              <span className="text-[#5B6874] shrink-0 font-semibold">{t('Your orders:')}</span>
              {orders.map((o) => (
                <button
                  key={o.id}
                  onClick={() => {
                    setSelectedOrder(o);
                    setSearchCode(o.trackingNumber);
                  }}
                  className={`px-2 py-0.5 rounded font-mono slashed-zero text-[11px] shrink-0 border transition-colors cursor-pointer ${
                    displayOrder?.trackingNumber === o.trackingNumber
                      ? 'bg-[#0B3B60] text-white border-[#0B3B60]'
                      : 'bg-white text-[#0B3B60] border-[#DCE1E5] hover:border-[#0B3B60]'
                  }`}
                >
                  {o.trackingNumber}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Live Timeline Display */}
        <div className="p-5 sm:p-6 max-h-[70svh] overflow-y-auto space-y-5">
          {!displayOrder ? (
            <div className="text-center py-10 px-4">
              <PackageCheck className="w-10 h-10 text-[#71787f] mx-auto mb-3 opacity-40" />
              <h3 className="font-bold text-sm text-[#1A242D]">{t('Track a shipment')}</h3>
              <p className="text-xs text-[#5B6874] mt-1 max-w-sm mx-auto">
                {t('Enter the tracking number from your order receipt to see where the parcel is. Your tracking number was shown on the confirmation screen and emailed to you if you gave an address.')}
              </p>
            </div>
          ) : (
            <>
              {/* The milestone line, first thing the buyer sees. */}
              <OrderMilestones order={displayOrder} />

              {/* Status summary banner */}
              <div className="bg-[#eaf5ff] p-3.5 rounded border border-[#c1c8cf] flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="text-[10px] uppercase font-bold text-[#5B6874] tracking-wider">
                    {t('Tracking Number')}
                  </div>
                  <CopyCode
                    code={displayOrder.trackingNumber}
                    className="text-base font-extrabold text-[#002541] hover:text-[#00875A]"
                  />
                  <div className="text-[#41474d] mt-0.5">
                    {t('Destination:')}{' '}<strong className="text-[#002541]">{displayOrder.destination.name}</strong>
                  </div>
                </div>

                <div className="text-right">
                  <span
                    className={`inline-block text-white font-bold text-[11px] px-2.5 py-0.5 rounded ${
                      displayOrder.orderStatus === 'delivered' ? 'bg-[#0B3B60]' : 'bg-[#00875A]'
                    }`}
                  >
                    {t(STATUS_LABELS[displayOrder.orderStatus])}
                  </span>
                  {(() => {
                    if (displayOrder.orderStatus === 'delivered') return null;
                    const state = scheduleState(displayOrder.eta, now);
                    if (!state) return null;
                    const tone =
                      state === 'late'
                        ? 'bg-amber-100 text-amber-800'
                        : state === 'due_soon'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-[#E9F0F7] text-[#0B3B60]';
                    const label =
                      state === 'late' ? t('Running late') : state === 'due_soon' ? t('Due now') : t('On schedule');
                    return (
                      <span className={`ml-1.5 inline-block text-[11px] font-bold px-2 py-0.5 rounded ${tone}`}>
                        {label}
                      </span>
                    );
                  })()}
                  <div className="text-[11px] text-[#5B6874] mt-1">
                    {displayOrder.orderStatus === 'delivered' ? t('Delivered on') : t('Estimated arrival:')}{' '}
                    <strong className="text-[#1A242D]">{displayOrder.estimatedDelivery}</strong>
                  </div>
                </div>
              </div>

              {/* Paid online: the buyer can finish a payment they left, or see it arrived */}
              {currentUser && isWaitingForPayment(displayOrder) ? (
                <div className="rounded border border-[#DCE1E5] px-3">
                  <OnlinePayment
                    key={displayOrder.id}
                    order={displayOrder}
                    initialPayment={null}
                    payerPhone={displayOrder.phone}
                    onDone={setSelectedOrder}
                  />
                </div>
              ) : (
                isOnlineMethod(displayOrder.paymentMethod) &&
                displayOrder.paymentStatus === 'paid' && (
                  <p className="flex items-center gap-1.5 text-xs font-bold text-[#00875A]">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {t('Paid with {method}', { method: paymentMethodLabel(displayOrder.paymentMethod) })}
                  </p>
                )
              )}

              {/* Timeline Milestones */}
              <div className="space-y-4 pl-2">
                {steps.map((st, idx) => (
                  <div key={idx} className="flex items-start gap-3 relative">
                    {/* Vertical connecting line */}
                    {idx < steps.length - 1 && (
                      <div className="absolute left-3.5 top-7 bottom-0 w-0.5 bg-[#DCE1E5]" />
                    )}

                    {/* Step Circle */}
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 z-10 ${
                      st.completed ? 'bg-[#00875A] text-white shadow-xs' : 'bg-slate-200 text-[#71787f]'
                    }`}>
                      {st.completed ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <Clock className="w-4 h-4" />
                      )}
                    </div>

                    {/* Step Details */}
                    <div className="flex-1 pb-3">
                      <div className="flex items-baseline justify-between">
                        <h4 className={`text-xs font-bold ${st.completed ? 'text-[#1A242D]' : 'text-[#71787f]'}`}>
                          {st.title}
                        </h4>
                        <span className="text-[10px] font-mono slashed-zero text-[#5B6874]">
                          {st.time}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5B6874] mt-0.5">
                        {st.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {displayOrder?.eta && displayOrder.orderStatus !== 'delivered' && (
                <p className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-[#0B3B60]">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('Expected')}{' '}{formatDeliveryWindow(displayOrder.eta, now)}
                  {scheduleState(displayOrder.eta, now) === 'late' && (
                    <span className="font-normal text-[#5B6874]">
                      {' '}{t('· later than promised. Call the rider or support below if you need an update.')}
                    </span>
                  )}
                </p>
              )}

              {/* Logistics Driver & Destination Info */}
              <div className="bg-[#fafbfc] p-3.5 rounded border border-[#DCE1E5] text-xs space-y-2">
                <h4 className="font-bold text-[#0B3B60] uppercase text-[11px] tracking-wider">
                  {t('Local Delivery Dispatch Details')}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[#41474d]">
                  <div>
                    <span className="text-[#5B6874]">{t('Recipient:')}</span> {displayOrder.recipientName}
                  </div>
                  <div>
                    <span className="text-[#5B6874]">{t('Phone:')}</span> +232 {displayOrder.phone}
                  </div>
                  <div className="sm:col-span-2">
                    <span className="text-[#5B6874]">{t('Street Address:')}</span> {displayOrder.streetAddress} {displayOrder.landmark && `(${displayOrder.landmark})`}
                  </div>
                  {displayOrder.riderName && (
                    <div className="sm:col-span-2 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#00875A]" aria-hidden="true" />
                      <span className="text-[#5B6874]">{t('Rider:')}</span> {displayOrder.riderName}
                      {displayOrder.riderPhone ? ` · +232 ${displayOrder.riderPhone}` : ''}
                    </div>
                  )}
                </div>
                <div className="pt-2 border-t border-[#DCE1E5] flex items-center justify-between text-[11px] text-[#5B6874]">
                  <div className="flex items-center gap-1.5 text-[#00875A] font-semibold">
                    <ShieldCheck className="w-4 h-4" />
                    <span>{t('Verified Carrier Handover')}</span>
                  </div>
                  <a
                    href={`tel:${SITE_CONTACT.phoneE164}`}
                    className="font-semibold transition-colors hover:text-[#00875A] hover:underline"
                  >
                    {t('Support line:')}{' '}{SITE_CONTACT.phoneDisplay}
                  </a>
                </div>
              </div>

              {/* Live courier map: Leaflet with OpenStreetMap tiles, fed by the rider's phone. */}
              <div className="rounded border border-[#DCE1E5] overflow-hidden">
                <div className="flex items-center justify-between gap-2 bg-[#F4F6F8] px-3 py-2 text-[11px] font-semibold text-[#0B3B60]">
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('Live courier map ·')}{' '}{displayOrder.destination.name}
                  </span>
                  {displayOrder.riderName && (
                    <span className="truncate text-[#5B6874]">{displayOrder.riderName}</span>
                  )}
                </div>
                {currentUser ? (
                  riderTrack?.latest ? (
                    <div>
                      <Suspense fallback={<div className="h-56 w-full animate-pulse rounded-xl bg-[#EEF2F5] dark:bg-[#132536]" aria-hidden="true" />}>
                        <LiveTrackingMap
                          positions={
                            riderTrack.history.length > 0 ? riderTrack.history : [riderTrack.latest]
                          }
                          riderName={riderTrack.riderName || displayOrder.riderName}
                        />
                      </Suspense>
                      {(() => {
                        const latest = riderTrack.latest;
                        const stale = isStaleFix(latest.timestamp, now);
                        const eta =
                          displayOrder.orderStatus === 'in_transit'
                            ? courierEta(latest, displayOrder.destination?.id)
                            : null;
                        return (
                          <>
                            {eta && !stale && (
                              <p className="px-3 pt-2 text-xs font-bold text-[#0B3B60]">
                                {eta.arriving
                                  ? t('Your courier is in your area now. Keep your phone close.')
                                  : t('About {roadKm} km from {name} · arriving in roughly {2}–{3}', { roadKm: eta.roadKm, name: displayOrder.destination.name, '2': formatMinutes(eta.minutes!.min), '3': formatMinutes(eta.minutes!.max) })}
                              </p>
                            )}
                            {stale && displayOrder.orderStatus === 'in_transit' && (
                              <p className="px-3 pt-2 text-[11px] font-semibold text-amber-700">
                                {t('The courier\'s phone has not reported for a while (weak signal or data is common on the road). The pin shows where they were last seen.')}
                              </p>
                            )}
                            <p className="px-3 py-1.5 text-[10px] text-[#5B6874]">
                              {t('Last seen')}{' '}{formatAge(latest.timestamp, now)} ({formatFixTime(latest.timestamp)})
                              {latest.accuracy ? t(' · within about {0} m', { '0': Math.round(latest.accuracy) }) : ''}
                            </p>
                          </>
                        );
                      })()}
                    </div>
                  ) : (
                    <p className="px-3 py-4 text-[11px] leading-relaxed text-[#5B6874]">
                      {displayOrder.orderStatus === 'in_transit'
                        ? t('Waiting for the courier to share a location. The map appears as soon as their phone sends the first fix.')
                        : displayOrder.orderStatus === 'delivered'
                          ? t('The courier did not share a location for this delivery.')
                          : t('The live map turns on when the courier starts the delivery.')}
                    </p>
                  )
                ) : (
                  <p className="px-3 py-4 text-[11px] leading-relaxed text-[#5B6874]">
                    {displayOrder.orderStatus === 'in_transit'
                      ? t('Sign in with the account that placed this order to follow the courier live.')
                      : t('Sign in to follow the courier on the live map once the parcel is on the way.')}
                  </p>
                )}
                {liveTrackingError && (
                  <p className="px-3 pb-2 text-[10px] font-semibold text-[#ba1a1a]">{liveTrackingError}</p>
                )}
              </div>

              {/* The handover key, shown only on request because it is what releases the
                  vendor's funds. The rider asks for it at the door. */}
              {currentUser &&
                ['paid_in_escrow', 'confirmed', 'packed', 'handed_to_rider', 'in_transit'].includes(
                  displayOrder.orderStatus as string,
                ) && (
                  <div className="rounded border border-[#DCE1E5] bg-white p-3.5 text-xs dark:border-[#1E2E3D] dark:bg-[#0F1B26]">
                    <h4 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0B3B60] dark:text-[#38BDF8]">
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('Your delivery key')}
                    </h4>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#5B6874] dark:text-slate-400">
                      {t('Give this 5-character key to the rider only when the parcel is in your hands. It confirms the handover and releases the vendor\'s payment.')}
                    </p>
                    {isKeyVisible && buyerKey ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span
                          aria-label={t('Delivery key')}
                          className="rounded bg-[#F4F6F8] px-3 py-1.5 font-mono slashed-zero text-xl font-black tracking-[0.35em] text-[#0B3B60] dark:bg-[#15222E] dark:text-[#8df7c1]"
                        >
                          {buyerKey}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIsKeyVisible(false)}
                          className="flex items-center gap-1 text-[11px] font-bold text-[#0B3B60] hover:underline dark:text-[#38BDF8]"
                        >
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('Hide')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleShowDeliveryKey()}
                        disabled={isKeyLoading}
                        className="mt-2 flex h-8 items-center gap-1.5 rounded bg-[#0B3B60] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#002541] disabled:opacity-50"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        {isKeyLoading ? t('Loading key…') : t('Show my delivery key')}
                      </button>
                    )}
                    {keyError && (
                      <p className="mt-2 rounded bg-[#ffdad6] p-2 text-[11px] font-semibold text-[#ba1a1a]">
                        {keyError}
                      </p>
                    )}
                  </div>
                )}

              {/* Handover confirmation: the buyer closes their own delivery, or the
                  assigned rider closes it with the phone number on the run. */}
              {displayOrder.orderStatus === 'delivered' ? (
                <>
                  <div className="bg-[#EEFCF4] border border-[#00875A]/35 rounded p-3.5 text-xs text-[#00704A]">
                    <div className="flex items-center gap-1.5 font-bold">
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      {t('Delivery confirmed')}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed">
                      {displayOrder.deliveryConfirmedBy === 'rider'
                        ? t('Confirmed by the rider{0}.', { '0': displayOrder.riderName ? ` (${displayOrder.riderName})` : '' })
                        : displayOrder.deliveryConfirmedBy === 'merchant'
                          ? t('Confirmed by the merchant.')
                          : t('Confirmed by the buyer.')}
                    </p>
                  </div>

                  {/* The buyer's own rating of the delivered order. Its average is what
                      the selling store shows in the directory and on its storefront. */}
                  {currentUser && (
                    <div className="bg-white dark:bg-[#0F1B26] border border-[#DCE1E5] dark:border-[#1E2E3D] rounded p-3.5 text-xs space-y-2">
                      <h4 className="font-bold text-[#0B3B60] dark:text-[#38BDF8] uppercase text-[11px] tracking-wider">
                        {t('Rate this order')}
                      </h4>
                      {ratingMessage ? (
                        <p className="text-[11px] font-semibold text-[#00704A] dark:text-[#8df7c1]">
                          {ratingMessage}
                        </p>
                      ) : (
                        <>
                          <p className="text-[11px] text-[#5B6874] dark:text-slate-400">
                            {t('How was the item and the delivery? Your stars and comment show on each item in this order and on the store, without your name.')}
                          </p>
                          <div className="flex items-center gap-1" role="group" aria-label={t('Star rating')}>
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => setRating(star)}
                                aria-label={star === 1 ? t('1 star') : t('{count} stars', { count: star })}
                                aria-pressed={rating === star}
                                className="p-0.5 cursor-pointer transition-transform hover:scale-110"
                              >
                                <Star
                                  className={`w-6 h-6 ${
                                    star <= rating
                                      ? 'fill-[#d97706] text-[#d97706]'
                                      : 'text-[#9aa5af] dark:text-slate-500'
                                  }`}
                                />
                              </button>
                            ))}
                            <span className="ml-1 text-[11px] font-semibold text-[#41474d] dark:text-slate-300">
                              {rating > 0 ? `${rating}/5` : ''}
                            </span>
                          </div>
                          <textarea
                            value={ratingComment}
                            onChange={(event) => setRatingComment(event.target.value)}
                            maxLength={500}
                            rows={2}
                            placeholder={t('Anything other buyers should know? (optional)')}
                            aria-label={t('Review comment')}
                            className="w-full px-2 py-1.5 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] text-xs text-[#1A242D] dark:text-slate-100 focus:border-[#0B3B60] dark:focus:border-[#38BDF8]"
                          />
                          <button
                            type="button"
                            onClick={handleSubmitRating}
                            disabled={isRating || rating < 1}
                            className="w-full h-9 rounded bg-[#0B3B60] hover:bg-[#002541] disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors"
                          >
                            {isRating ? t('Saving…') : t('Submit rating')}
                          </button>
                        </>
                      )}
                      {ratingError && (
                        <p className="text-[11px] font-semibold text-[#ba1a1a] bg-[#ffdad6] rounded p-2">
                          {ratingError}
                        </p>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="bg-white border border-[#DCE1E5] rounded p-3.5 text-xs space-y-2">
                  <h4 className="font-bold text-[#0B3B60] uppercase text-[11px] tracking-wider">
                    {t('Confirm this delivery')}
                  </h4>
                  {currentUser ? (
                    <button
                      type="button"
                      onClick={handleConfirmReceipt}
                      disabled={isConfirming}
                      className="w-full h-9 rounded bg-[#00875A] hover:bg-[#00704A] disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors"
                    >
                      {isConfirming ? t('Confirming…') : t('I received this order')}
                    </button>
                  ) : (
                    <p className="text-[11px] text-[#5B6874]">
                      {t('Sign in to the account that placed the order to confirm receipt.')}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowRiderForm((open) => !open)}
                      className="text-[11px] font-semibold text-[#0B3B60] hover:underline cursor-pointer"
                    >
                      {t('Delivering this parcel?')}
                    </button>
                    {onOpenRiderQueue && (
                      <button
                        type="button"
                        onClick={onOpenRiderQueue}
                        className="text-[11px] font-semibold text-[#00704A] hover:underline cursor-pointer"
                      >
                        {t('Open my rider dashboard')}
                      </button>
                    )}
                  </div>

                  {showRiderForm && (
                    <form onSubmit={handleRiderConfirm} className="flex gap-2">
                      <input
                        type="tel"
                        value={riderPhone}
                        onChange={(event) => setRiderPhone(event.target.value)}
                        placeholder={t('Rider phone (e.g. 076 123 456)')}
                        aria-label={t('Rider phone number')}
                        className="flex-1 h-9 px-2 rounded border border-[#DCE1E5] text-xs text-[#1A242D] bg-white focus:border-[#0B3B60]"
                      />
                      <button
                        type="submit"
                        disabled={isConfirming}
                        className="h-9 px-3 rounded bg-[#0B3B60] hover:bg-[#002541] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                      >
                        {t('Confirm')}
                      </button>
                    </form>
                  )}

                  {confirmError && (
                    <p className="text-[11px] font-semibold text-[#ba1a1a] bg-[#ffdad6] rounded p-2">
                      {confirmError}
                    </p>
                  )}
                </div>
              )}

              {/* A buyer who never received the parcel, or received the wrong one, can
                  open a dispute for support to review. */}
              {(reportDone || (displayOrder.orderStatus as string) === 'disputed') && (
                <div className="rounded border border-amber-300 bg-amber-50 p-3 text-[11px] font-semibold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                  {t('This order is under dispute. ABU support will review the report and contact the buyer and vendor.')}
                </div>
              )}
              {cancelMessage && (
                <div className="rounded border border-emerald-300 bg-emerald-50 p-3 text-[11px] font-semibold text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                  {cancelMessage}
                </div>
              )}
              {currentUser && (displayOrder.orderStatus as string) === 'placed' && !cancelMessage && (
                <div className="rounded border border-[#DCE1E5] bg-white p-3.5 text-xs dark:border-[#1E2E3D] dark:bg-[#0F1B26] space-y-2">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0B3B60] dark:text-[#38BDF8]">
                    {t('Changed your mind?')}
                  </h4>
                  <p className="text-[11px] text-[#41474d] dark:text-slate-300">
                    {t('You can cancel until the seller starts preparing your order. DealGuard refunds any payment it is holding. After that, report a problem instead.')}
                  </p>
                  {cancelError && (
                    <p role="alert" className="text-[11px] font-semibold text-[#ba1a1a] dark:text-red-300">
                      {cancelError}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handleCancelOrder}
                    disabled={isCancelling}
                    className="h-8 rounded border border-[#ba1a1a] px-3 text-[11px] font-bold text-[#ba1a1a] transition-colors hover:bg-[#ba1a1a] hover:text-white disabled:opacity-50 dark:text-red-300"
                  >
                    {isCancelling ? t('Cancelling…') : t('Cancel order')}
                  </button>
                </div>
              )}
              {currentUser &&
                !reportDone &&
                !['disputed', 'cancelled', 'refunded'].includes(displayOrder.orderStatus as string) && (
                  <div className="rounded border border-[#DCE1E5] bg-white p-3.5 text-xs dark:border-[#1E2E3D] dark:bg-[#0F1B26]">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0B3B60] dark:text-[#38BDF8]">
                      {t('Something wrong with this order?')}
                    </h4>
                    {isReportOpen ? (
                      <form onSubmit={handleReportProblem} className="mt-2 space-y-2">
                        <label
                          htmlFor="order-problem-reason"
                          className="block text-[11px] font-semibold text-[#41474d] dark:text-slate-300"
                        >
                          {t('What went wrong?')}
                        </label>
                        <textarea
                          id="order-problem-reason"
                          value={reportReason}
                          onChange={(event) => {
                            setReportReason(event.target.value);
                            setReportError('');
                          }}
                          rows={3}
                          maxLength={500}
                          placeholder={t('e.g. The parcel arrived damaged and the rider had already left.')}
                          className="w-full rounded border border-[#DCE1E5] bg-white px-2 py-1.5 text-xs text-[#1A242D] focus:border-[#0B3B60] dark:border-[#1E2E3D] dark:bg-[#0E1720] dark:text-slate-100"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={isReporting}
                            className="h-8 rounded bg-[#ba1a1a] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#93000a] disabled:opacity-50"
                          >
                            {isReporting ? t('Sending…') : t('Submit report')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsReportOpen(false);
                              setReportError('');
                            }}
                            disabled={isReporting}
                            className="h-8 rounded border border-[#DCE1E5] px-3 text-[11px] font-bold text-[#41474d] disabled:opacity-50 dark:border-[#1E2E3D] dark:text-slate-300"
                          >
                            {t('Cancel')}
                          </button>
                        </div>
                        {reportError && (
                          <p className="rounded bg-[#ffdad6] p-2 text-[11px] font-semibold text-[#ba1a1a]">
                            {reportError}
                          </p>
                        )}
                      </form>
                    ) : (
                      <>
                        <p className="mt-1 text-[11px] text-[#5B6874] dark:text-slate-400">
                          {t('Missing parcel, wrong item or damage? Report it and ABU support will step in before the vendor is paid.')}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setIsReportOpen(true);
                            setReportError('');
                          }}
                          className="mt-2 h-8 rounded border border-[#ba1a1a]/40 px-3 text-[11px] font-bold text-[#ba1a1a] transition-colors hover:bg-[#ffdad6] dark:border-rose-500/40 dark:text-rose-300 dark:hover:bg-rose-950/40"
                        >
                          {t('Report a problem')}
                        </button>
                      </>
                    )}
                  </div>
                )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-[#F4F6F8] border-t border-[#DCE1E5] text-right">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-[#0B3B60] hover:bg-[#002541] text-white text-xs font-bold rounded transition-colors"
          >
            {t('Close Tracker')}
          </button>
        </div>
      </div>
    </div>
  );
};
