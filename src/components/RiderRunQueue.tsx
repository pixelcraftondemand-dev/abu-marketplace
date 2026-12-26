import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, CheckCircle2, MapPin, Package, PackageCheck, Phone, Plus, Radio, RefreshCw, Store, Truck, X } from 'lucide-react';
import { api, type RiderRun } from '../services/api';
import { readRunKey, savedRuns, saveRuns, type RunKey } from '../lib/riderRuns';
import { formatMoney } from '../lib/westAfrica';
import { ActionButton, BOX, Problem, actionButton, useSend } from './FeedbackForms';
import { RiderLiveLocation } from './RiderLiveLocation';

interface RiderRunQueueProps {
  isOpen: boolean;
  /** The delivery whose link was just opened. */
  opened?: RunKey | null;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

const CLOSED = ['delivered', 'completed', 'cancelled', 'refunded'];
/** A finished delivery stays on the phone this long, then leaves the list. */
const KEEP_FINISHED_MS = 2 * 24 * 60 * 60 * 1000;

const STATUS: Record<string, { label: string; className: string }> = {
  placed: { label: 'Not packed yet', className: 'bg-[#fff4e5] text-[#8a4b00] dark:bg-amber-950/40 dark:text-amber-200' },
  packed: { label: 'Ready to collect', className: 'bg-[#f4ecff] text-[#5b21b6] dark:bg-violet-950/40 dark:text-violet-200' },
  in_transit: { label: 'Out for delivery', className: 'bg-[#eaf5ff] text-[#0B3B60] dark:bg-sky-950/40 dark:text-sky-200' },
  disputed: { label: 'Under review', className: 'bg-[#ffdad6] text-[#ba1a1a] dark:bg-red-950/40 dark:text-red-300' },
  delivered: { label: 'Delivered', className: 'bg-[#F1FBF5] text-[#00704A] dark:bg-emerald-950/40 dark:text-emerald-200' },
  completed: { label: 'Delivered', className: 'bg-[#F1FBF5] text-[#00704A] dark:bg-emerald-950/40 dark:text-emerald-200' },
  cancelled: { label: 'Cancelled', className: 'bg-[#ffdad6] text-[#ba1a1a] dark:bg-red-950/40 dark:text-red-300' },
  refunded: { label: 'Cancelled', className: 'bg-[#ffdad6] text-[#ba1a1a] dark:bg-red-950/40 dark:text-red-300' },
};

const PhoneLink: React.FC<{ phone: string }> = ({ phone }) => (
  <a
    href={`tel:${phone.replace(/[^\d+]/g, '')}`}
    className="inline-flex min-h-9 items-center gap-1.5 font-bold text-[#0B3B60] underline dark:text-[#38BDF8]"
  >
    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
    {phone}
  </a>
);

/**
 * A rider's deliveries.
 *
 * Each one is opened from the link its seller or ABU sent, and stays on this phone until it is
 * done. It says where to collect the parcel, where it goes and what cash to take, and closes with
 * the buyer's delivery key when DealGuard holds the payment.
 */
export const RiderRunQueue: React.FC<RiderRunQueueProps> = ({ isOpen, opened, onClose, onShowToast }) => {
  const [runs, setRuns] = useState<RiderRun[] | null>(null);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [isLiveLocationOpen, setIsLiveLocationOpen] = useState(false);

  /** Reads the deliveries on this phone again, with one more when a link was opened or typed. */
  const load = useCallback(async (extra?: RunKey | null): Promise<boolean> => {
    const wanted = [...(extra ? [extra] : []), ...savedRuns().filter((run) => run.order !== extra?.order)];
    if (!wanted.length) {
      setRuns([]);
      return true;
    }
    setIsLoading(true);
    setError('');
    try {
      const found = await api.getRiderRuns(wanted);
      const kept = found.filter(
        (run) => !CLOSED.includes(run.orderStatus) || !(Date.now() - Date.parse(run.deliveredAt || run.createdAt) > KEEP_FINISHED_MS),
      );
      setRuns(kept);
      saveRuns(kept.map((run) => ({ order: run.trackingNumber, code: run.code })));
      return !extra || found.some((run) => run.trackingNumber === extra.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your deliveries. Please try again.');
      return true;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void load(opened).then((works) => {
      if (!works) setError('This delivery link does not work. Ask the seller or ABU to send it again.');
    });
  }, [isOpen, opened, load]);

  if (!isOpen) return null;

  const active = (runs || []).filter((run) => !CLOSED.includes(run.orderStatus));
  const finished = (runs || []).filter((run) => CLOSED.includes(run.orderStatus));
  const outForDelivery = active.filter((run) => run.orderStatus === 'in_transit').length;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-[#002541]/75 p-0 backdrop-blur-xs animate-in fade-in duration-200 dark:bg-black/80 sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rider-title"
        className="relative flex max-h-[92svh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#DCE1E5] bg-white text-[#1A242D] shadow-2xl dark:border-[#1E2E3D] dark:bg-[#111D27] dark:text-[#F1F5F9] sm:rounded-lg"
      >
        <div className="flex shrink-0 items-center justify-between bg-[#0B3B60] px-4 py-3 text-white dark:bg-[#002541]">
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-[#8df7c1]" aria-hidden="true" />
            <h2 id="rider-title" className="text-base font-bold">
              Rider dashboard
            </h2>
          </div>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => void load()}
              disabled={isLoading}
              aria-label="Refresh"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close rider dashboard"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {error && <Problem>{error}</Problem>}

          {outForDelivery > 0 && (
            <button type="button" onClick={() => setIsLiveLocationOpen(true)} className={actionButton('quiet')}>
              <Radio className="h-4 w-4" aria-hidden="true" />
              Show buyers where I am
            </button>
          )}

          {active.map((run) => (
            <Run key={run.id} run={run} onChanged={() => load()} onShowToast={onShowToast} />
          ))}

          {runs !== null && active.length === 0 && (
            <div className="px-4 py-8 text-center">
              <PackageCheck className="mx-auto mb-3 h-10 w-10 text-[#71787e] opacity-40" aria-hidden="true" />
              <h3 className="text-sm font-bold">No deliveries to make</h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-[#5B6773] dark:text-slate-400">
                When you are given a delivery, the seller or ABU sends you a link. Open it on this phone and the
                delivery shows here.
              </p>
            </div>
          )}

          {adding ? (
            <AddRun
              onAdd={async (run) => {
                if (!(await load(run))) throw new Error('That number and code do not match a delivery. Check them and try again.');
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          ) : (
            <button type="button" onClick={() => setAdding(true)} className={actionButton('quiet')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add a delivery by its number
            </button>
          )}

          {finished.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-bold text-[#5B6773] dark:text-slate-400">Finished</h3>
              {finished.map((run) => (
                <div
                  key={run.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#E3E9EF] px-3 py-2.5 text-xs dark:border-[#1C2C3A]"
                >
                  <span className="min-w-0 truncate">
                    <strong>{run.trackingNumber}</strong> {run.recipientName}
                  </span>
                  <Status status={run.orderStatus} />
                </div>
              ))}
            </section>
          )}
        </div>
      </div>

      <RiderLiveLocation
        isOpen={isLiveLocationOpen}
        onClose={() => setIsLiveLocationOpen(false)}
        runs={runs || []}
        onShowToast={onShowToast}
      />
    </div>
  );
};

const Status: React.FC<{ status: string }> = ({ status }) => {
  const style = STATUS[status] || STATUS.placed;
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${style.className}`}>{style.label}</span>;
};

const row = 'flex items-start gap-2';
const icon = 'mt-0.5 h-4 w-4 shrink-0 text-[#5B6773] dark:text-slate-400';

/** One delivery, and the one thing the rider does next. */
const Run: React.FC<{
  run: RiderRun;
  onChanged: () => Promise<unknown>;
  onShowToast?: (msg: string) => void;
}> = ({ run, onChanged, onShowToast }) => {
  const [key, setKey] = useState('');
  // Six characters; a key issued before the change has five.
  const keyLength = run.keyLength === 5 ? 5 : 6;
  const { sending, problem, setProblem, send } = useSend('Could not check the key. Please try again.');
  const onItsWay = run.orderStatus === 'in_transit';
  const cash = run.collectSLE ? formatMoney(run.collectSLE, run.currency) : '';
  const fallback = 'Could not save that. Check your connection and try again.';

  return (
    <article className="space-y-3 rounded-lg border border-[#DCE1E5] bg-white p-3.5 text-sm dark:border-[#1E2E3D] dark:bg-[#0F1B26]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-extrabold text-[#0B3B60] dark:text-[#38BDF8]">{run.trackingNumber}</h3>
        <Status status={run.orderStatus} />
      </div>

      {!onItsWay &&
        run.sellers.map((seller, index) => (
          <div key={index} className={row}>
            <Store className={icon} aria-hidden="true" />
            <div className="min-w-0">
              <p>
                Collect from <strong>{seller.name}</strong>
                {seller.place ? `, ${seller.place}` : ''}
              </p>
              {seller.phone && <PhoneLink phone={seller.phone} />}
            </div>
          </div>
        ))}

      <div className={row}>
        <MapPin className={icon} aria-hidden="true" />
        <div className="min-w-0">
          <p>
            Take to <strong>{run.recipientName || 'the buyer'}</strong>,{' '}
            {[run.streetAddress, run.landmark, run.destinationName].filter(Boolean).join(', ')}
          </p>
          {run.phone && <PhoneLink phone={run.phone} />}
        </div>
      </div>

      <div className={row}>
        <Package className={icon} aria-hidden="true" />
        <p>{run.itemsSummary}</p>
      </div>

      <div className={row}>
        <Banknote className={icon} aria-hidden="true" />
        <p className={cash ? 'font-bold text-[#B8380F] dark:text-orange-300' : undefined}>
          {cash ? `Take ${cash} in cash` : 'Already paid. Take no money.'}
        </p>
      </div>

      {onItsWay && run.sellers.some((seller) => seller.phone) && (
        <p className="text-xs text-[#5B6773] dark:text-slate-400">
          Cannot deliver it? Call the seller:{' '}
          {run.sellers.filter((seller) => seller.phone).map((seller) => <PhoneLink key={seller.phone} phone={seller.phone} />)}
        </p>
      )}

      {run.orderStatus === 'placed' && (
        <p className="text-sm font-semibold text-[#8a4b00] dark:text-amber-200">Wait until the seller has packed it.</p>
      )}
      {run.orderStatus === 'disputed' && (
        <p className="text-sm font-semibold text-[#ba1a1a] dark:text-red-300">
          The buyer reported a problem. Ask ABU support before you do anything with this parcel.
        </p>
      )}
      {run.orderStatus === 'packed' && (
        <ActionButton
          tone="navy"
          label="I have the parcel"
          fallback={fallback}
          onPress={async () => {
            await api.markRiderPickedUp(run.id, run.code);
            await onChanged();
            onShowToast?.(`${run.trackingNumber} is on its way`);
          }}
        />
      )}
      {onItsWay && !run.needsKey && (
        <ActionButton
          tone="green"
          label="I delivered it"
          question={cash ? `Did the buyer take the parcel and pay you ${cash}?` : 'Does the buyer have the parcel in their hands?'}
          fallback={fallback}
          onPress={async () => {
            await api.confirmRiderDelivery(run.id, run.code);
            await onChanged();
            onShowToast?.(`${run.trackingNumber} is delivered`);
          }}
        />
      )}
      {onItsWay && run.needsKey && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (key.length !== keyLength) return;
            void send(async () => {
              const { message } = await api.verifyDeliveryKey(run.id, key, run.code);
              await onChanged();
              onShowToast?.(message);
            });
          }}
        >
          <p className="text-sm font-semibold">Give the parcel, then type the buyer’s {keyLength}-character delivery key.</p>
          <div className="flex gap-2">
            <input
              value={key}
              onChange={(event) => {
                setKey(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, keyLength));
                setProblem('');
              }}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={keyLength}
              aria-label={`Delivery key for ${run.trackingNumber}`}
              placeholder="Delivery key"
              className={`${BOX} slashed-zero tracking-widest placeholder:tracking-normal`}
            />
            <button
              type="submit"
              disabled={sending || key.length !== keyLength}
              aria-busy={sending}
              className={`${actionButton('green')} max-w-36`}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Delivered
            </button>
          </div>
          {problem && <Problem>{problem}</Problem>}
        </form>
      )}
    </article>
  );
};

/** For a rider whose link will not open: the order number and code, read out over the phone. */
const AddRun: React.FC<{ onAdd: (run: RunKey) => Promise<void>; onCancel: () => void }> = ({ onAdd, onCancel }) => {
  const [order, setOrder] = useState('');
  const [code, setCode] = useState('');
  const { sending, problem, setProblem, send } = useSend('Could not load that delivery. Please try again.');

  return (
    <form
      className="space-y-2 rounded-lg border border-[#DCE1E5] p-3.5 dark:border-[#1E2E3D]"
      onSubmit={(event) => {
        event.preventDefault();
        const run = readRunKey(`${order.trim()} ${code.trim()}`);
        if (!run) return setProblem('Type the order number, such as ABU-SL-7KQ2-M4XZ, and its 6-digit code.');
        void send(() => onAdd(run));
      }}
    >
      <p className="text-sm">The code is the last 6 digits of the link you were sent.</p>
      <input
        value={order}
        onChange={(event) => setOrder(event.target.value.toUpperCase())}
        autoCapitalize="characters"
        autoComplete="off"
        aria-label="Order number"
        placeholder="Order number, ABU-SL-…"
        className={BOX}
      />
      <input
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric"
        autoComplete="off"
        aria-label="Delivery code"
        placeholder="6-digit code"
        className={BOX}
      />
      {problem && <Problem>{problem}</Problem>}
      <div className="flex gap-2">
        <button type="submit" disabled={sending} aria-busy={sending} className={actionButton('navy')}>
          Open the delivery
        </button>
        <button type="button" onClick={onCancel} disabled={sending} className={`${actionButton('quiet')} max-w-28`}>
          Cancel
        </button>
      </div>
    </form>
  );
};
