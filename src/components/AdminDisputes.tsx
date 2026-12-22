import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Filter,
  Loader2,
  MessageSquareWarning,
  RefreshCw,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { api, type DisputeRow, type DisputeStatus } from '../services/api';
import { formatMoney, type CurrencyCode } from '../lib/westAfrica';

interface AdminDisputesProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast?: (message: string) => void;
}

type FilterValue = DisputeStatus | 'all';

const STATUS_STYLES: Record<
  DisputeStatus,
  { label: string; className: string; icon: React.ReactNode }
> = {
  open: {
    label: 'Open',
    className: 'bg-amber-50 text-amber-800 border-amber-300',
    icon: <Clock className="h-3.5 w-3.5" />,
  },
  resolved: {
    label: 'Resolved',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
  },
  dismissed: {
    label: 'Dismissed',
    className: 'bg-slate-100 text-slate-700 border-slate-300',
    icon: <XCircle className="h-3.5 w-3.5" />,
  },
};

const FILTERS: FilterValue[] = ['open', 'resolved', 'dismissed', 'all'];

function when(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

const STOOD_AT: Record<string, string> = {
  placed: 'not packed yet',
  packed: 'packed',
  handed_to_rider: 'on the way',
  in_transit: 'on the way',
  delivered: 'delivered',
  completed: 'delivered',
};

type DisputedOrder = NonNullable<DisputeRow['order']>;
type Decision = 'resolve' | 'dismiss';

/** Where the buyer's money is, which decides what support can do with it. */
function moneyNow(order: DisputedOrder, money: (value: number) => string): string {
  const left = Math.round((order.totalSLE - order.refundedSLE) * 100) / 100;
  if (order.held) return `DealGuard holds ${money(left)}`;
  if (order.paymentMethod === 'cash') return 'Paid in cash, so ABU holds no money';
  return order.refundedSLE >= order.totalSLE ? 'Already refunded' : 'The seller has already been paid';
}

/** What pressing the button will do, in full, before anyone presses it. */
function outcome(action: Decision, order: DisputedOrder | null, amount: string, money: (value: number) => string): string {
  if (!order) return 'This order is no longer on ABU.';
  const seller = order.kind === 'service' ? 'artisan' : 'seller';
  const arrived = ['delivered', 'completed'].includes(order.stoodAt);
  if (action === 'dismiss') {
    if (!arrived) {
      return order.held
        ? `The order carries on and DealGuard keeps holding the money. The ${seller} is paid after delivery, as usual.`
        : 'The order carries on. No money moves.';
    }
    return order.held ? `The ${seller} is paid and the order is finished.` : 'The order is finished. No money moves.';
  }
  if (order.held) {
    return Number(amount) > 0
      ? `${money(Number(amount))} goes back to the buyer and the ${seller} is paid the rest.`
      : 'All the money goes back to the buyer.';
  }
  return order.paymentMethod === 'cash'
    ? `The order is closed as refunded. ABU moves no money: the ${seller} gives the cash back.`
    : `The order is closed as refunded. ABU moves no money: get it back from the ${seller} first.`;
}

const PhoneLink: React.FC<{ phone: string }> = ({ phone }) =>
  phone ? (
    <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="font-bold text-[#0B3B60] underline dark:text-[#38BDF8]">
      {phone}
    </a>
  ) : null;

/**
 * The support queue of buyer complaints.
 *
 * Every row is a report the buyer opened from their order or booking. Opening one stops the
 * order and keeps its payment where it is, so this board shows what support needs to decide:
 * the buyer's words, what was bought, who to call, and where the money is.
 */
export const AdminDisputes: React.FC<AdminDisputesProps> = ({ isOpen, onClose, onShowToast }) => {
  const [disputes, setDisputes] = useState<DisputeRow[]>([]);
  const [filter, setFilter] = useState<FilterValue>('open');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closingAction, setClosingAction] = useState<Decision>('resolve');
  const [resolutionDraft, setResolutionDraft] = useState('');
  /** How much goes back; empty means all of it. */
  const [amount, setAmount] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const load = async (nextFilter: FilterValue = filter) => {
    setIsLoading(true);
    setError('');
    try {
      const data = await api.getAdminDisputes(nextFilter === 'all' ? undefined : nextFilter);
      setDisputes(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load disputes');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void load(filter);
      setClosingId(null);
      setActionError('');
    }
    // A filter change is the trigger; `load` itself is intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, filter]);

  const startClosing = (dispute: DisputeRow, action: Decision) => {
    setClosingId(dispute.id);
    setClosingAction(action);
    setResolutionDraft('');
    setAmount('');
    setActionError('');
    setNotice('');
  };

  const handleCloseDispute = async (dispute: DisputeRow) => {
    if (closingAction === 'resolve' && resolutionDraft.trim().length < 5) {
      setActionError('Say what you decided and why. The buyer and the seller both read it.');
      return;
    }
    const held = Boolean(dispute.order?.held);
    const refundAmount = held && closingAction === 'resolve' && amount.trim() ? Number(amount) : undefined;
    if (refundAmount !== undefined && !(refundAmount > 0)) {
      setActionError('Enter how much to give back, or leave it empty for all of it.');
      return;
    }
    setIsSaving(true);
    setActionError('');
    try {
      const text = await api.closeAdminDispute(dispute.id, {
        action: closingAction,
        resolution: resolutionDraft.trim(),
        refundAmount,
        // Without money in DealGuard there is nothing for ABU to move.
        settleInEscrow: held,
      });
      setNotice(text);
      onShowToast?.(text);
      setClosingId(null);
      setResolutionDraft('');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not close the dispute');
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, onClose]);

  const openCount = useMemo(
    () => disputes.filter((dispute) => dispute.status === 'open').length,
    [disputes],
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buyer disputes"
        className="flex max-h-[92svh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#1E2E3D] dark:bg-[#0E1720]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-[#002541] px-4 py-4 text-white dark:border-[#1E2E3D] sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <MessageSquareWarning className="h-5 w-5 shrink-0 text-[#8df7c1]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-black tracking-tight sm:text-base">Buyer disputes</h2>
              <p className="truncate text-[11px] text-slate-300">
                {disputes.length} shown · {openCount} open
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void load()}
              disabled={isLoading}
              aria-label="Refresh disputes"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close disputes"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 px-4 py-2.5 dark:border-[#1E2E3D] sm:px-6">
          <Filter className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          {FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              aria-pressed={filter === value}
              className={`h-7 whitespace-nowrap rounded px-2.5 text-[11px] font-bold transition-colors ${
                filter === value
                  ? 'bg-[#0B3B60] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#15222E] dark:text-slate-300 dark:hover:bg-[#1E2E3D]'
              }`}
            >
              {value === 'all' ? 'All' : value.charAt(0).toUpperCase() + value.slice(1)}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-6">
          {notice && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">{notice}</span>
              <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-700">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">{error}</span>
            </div>
          )}

          {isLoading && disputes.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-16 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
              <span className="text-xs font-semibold">Loading disputes...</span>
            </div>
          )}

          {!isLoading && disputes.length === 0 && !error && (
            <div className="flex flex-col items-center gap-2 py-16 text-slate-500">
              <ShieldCheck className="h-8 w-8 text-slate-300" aria-hidden="true" />
              <span className="text-xs font-semibold">
                No {filter === 'all' ? '' : filter} disputes right now.
              </span>
            </div>
          )}

          {disputes.map((dispute) => {
            const style = STATUS_STYLES[dispute.status] || STATUS_STYLES.open;
            const order = dispute.order;
            const money = (value: number) => formatMoney(value, (order?.currency || 'SLE') as CurrencyCode);
            return (
              <article
                key={dispute.id}
                className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-[#1E2E3D] dark:bg-[#111D27]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-mono slashed-zero text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8]">
                      {order?.trackingNumber || dispute.order_id}
                    </span>
                    {order?.kind === 'service' && (
                      <span className="rounded-full border border-slate-300 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:border-slate-600 dark:text-slate-300">
                        Artisan job
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${style.className}`}
                    >
                      {style.icon}
                      {style.label}
                    </span>
                  </div>
                  <span className="whitespace-nowrap text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {when(dispute.created_at)}
                  </span>
                </div>

                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                  “{dispute.reason}”
                </p>

                {order && (
                  <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs text-slate-700 dark:text-slate-200 sm:grid-cols-2">
                    <div>
                      <dt className="font-bold text-slate-500 dark:text-slate-400">Order</dt>
                      {order.items.map((item, index) => (
                        <dd key={index} className={item.status === 'cancelled' ? 'line-through opacity-60' : undefined}>
                          {item.quantity} × {item.title}, {money(item.amountSLE)}
                        </dd>
                      ))}
                      <dd className="font-bold">
                        Total {money(order.totalSLE)}
                        {order.refundedSLE > 0 ? `, ${money(order.refundedSLE)} given back` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-500 dark:text-slate-400">Money</dt>
                      <dd className={order.held ? 'font-bold text-[#00704A] dark:text-[#8df7c1]' : undefined}>
                        {moneyNow(order, money)}
                      </dd>
                      <dd>When reported: {STOOD_AT[order.stoodAt] || order.stoodAt}</dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-500 dark:text-slate-400">Buyer</dt>
                      <dd>
                        {order.buyerName || 'No name'} <PhoneLink phone={order.buyerPhone} />
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-slate-500 dark:text-slate-400">
                        {order.kind === 'service' ? 'Artisan' : order.sellers.length > 1 ? 'Sellers' : 'Seller'}
                      </dt>
                      {order.sellers.length === 0 && <dd>Not on ABU any more</dd>}
                      {order.sellers.map((seller, index) => (
                        <dd key={index} className="break-words">
                          {seller.name} <PhoneLink phone={seller.phone} />
                          {seller.email && <span className="block text-slate-500 dark:text-slate-400">{seller.email}</span>}
                        </dd>
                      ))}
                    </div>
                  </dl>
                )}

                {dispute.status !== 'open' && (
                  <div className="mt-2 rounded-lg bg-slate-50 p-2 text-[11px] text-slate-700 dark:bg-[#15222E] dark:text-slate-300">
                    <strong>Resolution:</strong> {dispute.resolution || 'No note recorded.'}
                    {dispute.resolved_at && (
                      <span className="mt-0.5 block text-[10px] text-slate-500 dark:text-slate-400">
                        Closed {when(dispute.resolved_at)}
                      </span>
                    )}
                  </div>
                )}

                {dispute.status === 'open' && (
                  <div className="mt-3 border-t border-slate-200 pt-2.5 dark:border-[#1E2E3D]">
                    {closingId === dispute.id ? (
                      <div className="space-y-2">
                        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                          {closingAction === 'resolve' ? 'The buyer is right' : 'Close without a refund'}
                        </p>
                        {closingAction === 'resolve' && order?.held && (
                          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                            How much goes back to the buyer ({order.currency}). Leave it empty for all of it.
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              value={amount}
                              onChange={(event) => {
                                setAmount(event.target.value);
                                setActionError('');
                              }}
                              aria-label="Amount to give back"
                              placeholder={String(Math.round((order.totalSLE - order.refundedSLE) * 100) / 100)}
                              className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 focus:border-[#00875A] dark:border-[#1E4366] dark:bg-[#041424] dark:text-white sm:max-w-48"
                            />
                          </label>
                        )}
                        <label
                          htmlFor={`dispute-resolution-${dispute.id}`}
                          className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
                        >
                          What you decided and why
                          {closingAction === 'resolve' ? '' : ' (optional)'}. The buyer and the seller both read this.
                        </label>
                        <textarea
                          id={`dispute-resolution-${dispute.id}`}
                          aria-label="What you decided and why"
                          value={resolutionDraft}
                          onChange={(event) => {
                            setResolutionDraft(event.target.value);
                            setActionError('');
                          }}
                          rows={2}
                          maxLength={500}
                          className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 focus:border-[#00875A] dark:border-[#1E4366] dark:bg-[#041424] dark:text-white"
                        />
                        <p className="rounded-lg bg-slate-50 p-2 text-xs font-semibold text-slate-700 dark:bg-[#15222E] dark:text-slate-200">
                          {outcome(closingAction, order, amount, money)}
                        </p>
                        {actionError && (
                          <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-300">{actionError}</p>
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCloseDispute(dispute)}
                            disabled={isSaving}
                            className={`flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-bold text-white disabled:opacity-50 ${
                              closingAction === 'resolve'
                                ? 'bg-rose-600 hover:bg-rose-700'
                                : 'bg-[#00875A] hover:bg-[#00704A]'
                            }`}
                          >
                            {isSaving ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : closingAction === 'resolve' ? (
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {isSaving ? 'Saving…' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClosingId(null);
                              setResolutionDraft('');
                              setActionError('');
                            }}
                            disabled={isSaving}
                            className="h-10 rounded-lg border border-slate-300 px-4 text-xs font-bold text-slate-600 disabled:opacity-50 dark:border-[#1E2E3D] dark:text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startClosing(dispute, 'resolve')}
                          className="h-10 rounded-lg bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-700"
                        >
                          Refund the buyer
                        </button>
                        <button
                          type="button"
                          onClick={() => startClosing(dispute, 'dismiss')}
                          className="h-10 rounded-lg border border-[#00875A] px-4 text-xs font-bold text-[#00704A] hover:bg-[#F1FBF5] dark:text-[#8df7c1] dark:hover:bg-[#06301f]"
                        >
                          Close without a refund
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
};
