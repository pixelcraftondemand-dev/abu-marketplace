import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, KeyRound, MapPin, PackageCheck, Phone, Radio, RefreshCw, Truck, X } from 'lucide-react';
import { api, type RiderRun } from '../services/api';
import { RiderLiveLocation } from './RiderLiveLocation';

interface RiderRunQueueProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

/** The phone number last used on this device, so a rider does not retype it every run. */
const PHONE_KEY = 'abu.rider.phone';

function when(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function money(amount: number): string {
  return `SLE ${new Intl.NumberFormat('en-US').format(Math.round(amount))}`;
}

/** The rider-facing name for each stage; the stored codes stay internal. */
const STATUS_LABELS: Record<string, string> = {
  placed: 'Waiting for merchant',
  packed: 'Ready for pickup',
  in_transit: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

function isCashOnDelivery(method: string): boolean {
  return method === 'cash' || method === 'cash_on_delivery';
}

/**
 * A courier's run queue.
 *
 * The rider enters the phone number the merchant or admin assigned to their deliveries and
 * sees every run on it — buyer, address, items and the cash to collect — then closes each
 * one with a single handover confirmation. Identity is the phone number in this phase, so
 * the queue never shows anything but the runs assigned to that number.
 */
export const RiderRunQueue: React.FC<RiderRunQueueProps> = ({ isOpen, onClose, onShowToast }) => {
  const [phone, setPhone] = useState('');
  const [runs, setRuns] = useState<RiderRun[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState('');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [pickingUpId, setPickingUpId] = useState<string | null>(null);
  const [isLiveLocationOpen, setIsLiveLocationOpen] = useState(false);
  const [keyRunId, setKeyRunId] = useState<string | null>(null);
  const [deliveryKey, setDeliveryKey] = useState('');
  const [verifyingKeyId, setVerifyingKeyId] = useState<string | null>(null);

  const load = async (value: string) => {
    setError('');
    if (value.replace(/\D/g, '').length < 6) {
      setError('Enter the phone number your dispatcher assigned to your deliveries');
      return;
    }
    setIsLoading(true);
    try {
      const data = await api.getRiderRuns(value.trim());
      setRuns(data);
      setHasSearched(true);
      try {
        window.localStorage.setItem(PHONE_KEY, value.trim());
      } catch {
        // Private browsing: the queue still works, it just will not be remembered.
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your runs');
    } finally {
      setIsLoading(false);
    }
  };

  // Opening the queue with a saved number loads that rider's runs straight away.
  useEffect(() => {
    if (!isOpen) return;
    let saved = '';
    try {
      saved = window.localStorage.getItem(PHONE_KEY) || '';
    } catch {
      saved = '';
    }
    if (saved) {
      setPhone(saved);
      void load(saved);
    }
  }, [isOpen]);

  const handlePickup = async (run: RiderRun) => {
    setPickingUpId(run.id);
    setError('');
    try {
      await api.markRiderPickedUp(run.id, phone.trim());
      await load(phone);
      onShowToast?.(`Picked up ${run.trackingNumber}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start this delivery');
    } finally {
      setPickingUpId(null);
    }
  };

  const handleConfirm = async (run: RiderRun) => {
    setConfirmingId(run.id);
    setError('');
    try {
      await api.confirmRiderDelivery(run.id, phone.trim());
      await load(phone);
      onShowToast?.(`Delivery confirmed for ${run.trackingNumber}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm the delivery');
      // DealGuard orders need the buyer's key: open the key form straight away.
      if ((err as { code?: string | null })?.code === 'DELIVERY_KEY_REQUIRED') {
        setDeliveryKey('');
        setKeyRunId(run.id);
      }
    } finally {
      setConfirmingId(null);
    }
  };

  /** The buyer reads out the 5-character key; matching it releases the escrow. */
  const handleVerifyKey = async (event: React.FormEvent, run: RiderRun) => {
    event.preventDefault();
    const code = deliveryKey.trim().toUpperCase();
    if (code.length !== 5) {
      setError('Enter the 5-character delivery key the buyer shows you');
      return;
    }
    setVerifyingKeyId(run.id);
    setError('');
    try {
      await api.verifyDeliveryKey(run.id, code, phone.trim());
      setKeyRunId(null);
      setDeliveryKey('');
      await load(phone);
      onShowToast?.(`Delivery key accepted for ${run.trackingNumber}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify the delivery key');
    } finally {
      setVerifyingKeyId(null);
    }
  };

  if (!isOpen) return null;

  const activeRuns = runs.filter((run) => !['delivered', 'cancelled'].includes(run.orderStatus));
  const closedRuns = runs.filter((run) => ['delivered', 'cancelled'].includes(run.orderStatus));
  const outForDelivery = activeRuns.filter((run) => run.orderStatus === 'in_transit').length;
  const cashToCollect = activeRuns
    .filter((run) => isCashOnDelivery(run.paymentMethod))
    .reduce((sum, run) => sum + run.totalSLE, 0);

  const renderRun = (run: RiderRun) => {
    const closed = ['delivered', 'cancelled'].includes(run.orderStatus);
    const collectsCash = isCashOnDelivery(run.paymentMethod) && !closed;
    return (
      <div
        key={run.id}
        className="rounded-lg border border-[#E3E9EF] dark:border-[#1C2C3A] bg-white dark:bg-[#0F1B26] p-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8]">
                {run.trackingNumber || run.id}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                  run.orderStatus === 'delivered'
                    ? 'bg-[#F0FBF6] text-[#00704A]'
                    : run.orderStatus === 'cancelled'
                      ? 'bg-[#ffdad6] text-[#ba1a1a]'
                      : run.orderStatus === 'in_transit'
                        ? 'bg-[#eaf5ff] text-[#0B3B60]'
                        : run.orderStatus === 'packed'
                          ? 'bg-[#f4ecff] text-[#5b21b6]'
                          : 'bg-[#fff4e5] text-[#8a4b00]'
                }`}
              >
                {STATUS_LABELS[run.orderStatus] || run.orderStatus}
              </span>
            </div>
            <div className="mt-1 text-[11px] font-semibold text-[#1A242D] dark:text-slate-200">
              {run.recipientName || 'Recipient not recorded'}
              {run.phone && (
                <a
                  href={`tel:${run.phone.replace(/[^\d+]/g, '')}`}
                  className="ml-2 inline-flex items-center gap-1 font-normal text-[#0B3B60] dark:text-[#38BDF8] hover:underline"
                >
                  <Phone className="w-3 h-3" aria-hidden="true" />
                  +232 {run.phone}
                </a>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#5A6872] dark:text-slate-400">
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" aria-hidden="true" />
                {run.streetAddress || run.destinationId}
                {run.landmark ? ` (${run.landmark})` : ''}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3" aria-hidden="true" />
                {when(run.dispatchedAt || run.createdAt)}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#42474e] dark:text-slate-300">
              {run.quantity} item{run.quantity === 1 ? '' : 's'}
              {run.itemsSummary ? ` · ${run.itemsSummary}` : ''}
            </p>
            {collectsCash && (
              <p className="mt-1 text-[11px] font-bold text-[#D84315]">
                Collect {money(run.totalSLE)} in cash on delivery
              </p>
            )}
            {closed && run.deliveryConfirmedBy && (
              <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[#00704A]">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                Confirmed by {run.deliveryConfirmedBy}
                {run.deliveredAt ? ` · ${when(run.deliveredAt)}` : ''}
              </p>
            )}
          </div>

          {!closed && (
            <div className="flex shrink-0 flex-col items-end gap-1">
              {run.orderStatus === 'packed' && (
                <button
                  type="button"
                  onClick={() => void handlePickup(run)}
                  disabled={pickingUpId === run.id}
                  className="flex items-center gap-1.5 rounded bg-[#0B3B60] px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#002541] disabled:opacity-50 cursor-pointer"
                >
                  <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                  {pickingUpId === run.id ? 'Starting…' : 'Mark picked up'}
                </button>
              )}
              {run.orderStatus === 'in_transit' && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleConfirm(run)}
                    disabled={confirmingId === run.id}
                    className="flex items-center gap-1.5 rounded bg-[#00875A] px-3 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-[#00704A] disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {confirmingId === run.id ? 'Confirming…' : 'Mark delivered'}
                  </button>
                  {keyRunId === run.id ? (
                    <form onSubmit={(event) => void handleVerifyKey(event, run)} className="flex items-center gap-1">
                      <input
                        value={deliveryKey}
                        onChange={(event) => setDeliveryKey(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5))}
                        inputMode="text"
                        autoComplete="off"
                        maxLength={5}
                        aria-label={`Delivery key for ${run.trackingNumber}`}
                        placeholder="5-char key"
                        className="h-8 w-24 rounded border border-[#DCE1E5] bg-white px-2 font-mono text-[11px] font-bold tracking-widest text-[#1A242D] focus:border-[#0B3B60] focus:outline-none dark:border-[#1E2E3D] dark:bg-[#111D27] dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={verifyingKeyId === run.id || deliveryKey.length !== 5}
                        className="h-8 rounded bg-[#0B3B60] px-2 text-[10px] font-bold text-white hover:bg-[#002541] disabled:opacity-50"
                      >
                        {verifyingKeyId === run.id ? 'Checking…' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setKeyRunId(null);
                          setDeliveryKey('');
                        }}
                        aria-label="Cancel delivery key entry"
                        className="grid h-8 w-8 place-items-center rounded text-[#5A6872] hover:bg-black/5 dark:text-slate-400 dark:hover:bg-white/10"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setKeyRunId(run.id);
                        setDeliveryKey('');
                        setError('');
                      }}
                      className="flex items-center gap-1.5 rounded border border-[#DCE1E5] px-3 py-1.5 text-[11px] font-bold text-[#0B3B60] transition-colors hover:bg-black/5 dark:border-[#1E2E3D] dark:text-[#38BDF8] dark:hover:bg-white/10"
                    >
                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                      Use delivery key
                    </button>
                  )}
                </>
              )}
              {run.orderStatus === 'placed' && (
                <span className="text-[10px] font-semibold text-[#8a4b00] dark:text-amber-300">
                  Waiting for the merchant to pack
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#002541]/75 dark:bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
      <div
        className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#DCE1E5] bg-white text-[#1A242D] shadow-2xl dark:border-[#1E2E3D] dark:bg-[#111D27] dark:text-[#F1F5F9] sm:rounded-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between bg-[#0B3B60] px-4 py-3 text-white dark:bg-[#002541]">
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-[#8df7c1]" />
            <div>
              <h2 className="text-sm font-bold sm:text-base">Dispatch rider dashboard</h2>
              <p className="text-[11px] text-[#d0e4ff]">
                Your assigned parcels · pick up, deliver and keep status current
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rider dashboard"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="shrink-0 border-b border-[#DCE1E5] bg-[#F4F6F8] p-4 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void load(phone);
            }}
            className="flex gap-2"
          >
            <input
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Your dispatch phone (e.g. 076 123 456)"
              aria-label="Rider phone number"
              className="h-10 flex-1 rounded border border-[#DCE1E5] bg-white px-3 text-xs font-medium text-[#1A242D] focus:border-[#0B3B60] focus:outline-none dark:border-[#1E2E3D] dark:bg-[#111D27] dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={isLoading}
              className="flex h-10 cursor-pointer items-center gap-1.5 rounded bg-[#0B3B60] px-4 text-xs font-bold text-white transition-colors hover:bg-[#002541] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              {isLoading ? 'Loading…' : 'Find my runs'}
            </button>
          </form>
          <p className="mt-2 text-[11px] leading-relaxed text-[#5A6872] dark:text-slate-400">
            A run appears here once a merchant or an admin assigns this phone number to the
            delivery. The number is your key to the dashboard, so keep it private.
          </p>
          {error && (
            <p className="mt-2 rounded bg-[#ffdad6] p-2 text-[11px] font-semibold text-[#ba1a1a]">
              {error}
            </p>
          )}
          {hasSearched && runs.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded border border-[#DCE1E5] bg-white p-2 dark:border-[#1E2E3D] dark:bg-[#111D27]">
                <p className="text-[10px] uppercase tracking-wide text-[#5A6872] dark:text-slate-400">Active</p>
                <p className="text-sm font-extrabold text-[#0B3B60] dark:text-white">{activeRuns.length}</p>
              </div>
              <div className="rounded border border-[#DCE1E5] bg-white p-2 dark:border-[#1E2E3D] dark:bg-[#111D27]">
                <p className="text-[10px] uppercase tracking-wide text-[#5A6872] dark:text-slate-400">Out for delivery</p>
                <p className="text-sm font-extrabold text-[#0B3B60] dark:text-white">{outForDelivery}</p>
              </div>
              <div className="rounded border border-[#DCE1E5] bg-white p-2 dark:border-[#1E2E3D] dark:bg-[#111D27]">
                <p className="text-[10px] uppercase tracking-wide text-[#5A6872] dark:text-slate-400">Cash to collect</p>
                <p className="text-sm font-extrabold text-[#D84315]">{money(cashToCollect)}</p>
              </div>
            </div>
          )}
          {outForDelivery > 0 && (
            <button
              type="button"
              onClick={() => setIsLiveLocationOpen(true)}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded border border-[#00875A]/40 bg-[#F0FBF6] px-3 py-2 text-[11px] font-bold text-[#00704A] transition-colors hover:bg-[#e2f7ee] dark:border-[#8df7c1]/30 dark:bg-[#06301f] dark:text-[#8df7c1] dark:hover:bg-[#083a26]"
            >
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              Share live location for {outForDelivery} run{outForDelivery === 1 ? '' : 's'}
            </button>
          )}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          {!hasSearched && !isLoading ? (
            <div className="px-4 py-10 text-center">
              <PackageCheck className="mx-auto mb-3 h-10 w-10 text-[#73777f] opacity-40" />
              <p className="text-xs text-[#5A6872] dark:text-slate-400">
                Enter your dispatch phone number to open your delivery dashboard.
              </p>
            </div>
          ) : runs.length === 0 && !isLoading ? (
            <div className="px-4 py-10 text-center">
              <Truck className="mx-auto mb-3 h-10 w-10 text-[#73777f] opacity-40" />
              <h3 className="text-sm font-bold">No runs on this number</h3>
              <p className="mx-auto mt-1 max-w-sm text-xs text-[#5A6872] dark:text-slate-400">
                Nothing has been assigned to this phone yet. Ask the merchant or the ABU
                dispatch desk to add your number to the delivery, then refresh.
              </p>
            </div>
          ) : (
            <>
              {activeRuns.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#0B3B60] dark:text-[#38BDF8]">
                    Active runs ({activeRuns.length})
                  </h3>
                  {activeRuns.map(renderRun)}
                </div>
              )}
              {closedRuns.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#5A6872] dark:text-slate-400">
                    Completed ({closedRuns.length})
                  </h3>
                  {closedRuns.map(renderRun)}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 justify-end border-t border-[#DCE1E5] bg-[#F4F6F8] p-3 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded bg-[#0B3B60] px-4 py-1.5 text-xs font-bold text-white transition-colors hover:bg-[#002541]"
          >
            Close
          </button>
        </div>
      </div>

      <RiderLiveLocation
        isOpen={isLiveLocationOpen}
        onClose={() => setIsLiveLocationOpen(false)}
        phone={phone.trim()}
        runs={runs}
        onShowToast={onShowToast}
      />
    </div>
  );
};
