import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, MapPin, Phone, RefreshCw, Truck, UserCheck } from 'lucide-react';
import { api, type AdminOrderRow } from '../services/api';

interface AdminOrdersBoardProps {
  onShowToast: (msg: string) => void;
}

const FILTERS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All orders' },
  { value: 'placed', label: 'Awaiting dispatch' },
  { value: 'in_transit', label: 'In transit' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  placed: { label: 'Placed', className: 'bg-[#FFF4E5] text-[#8a4b00]' },
  in_transit: { label: 'In transit', className: 'bg-[#eaf5ff] text-[#0B3B60]' },
  delivered: { label: 'Delivered', className: 'bg-[#F0FBF6] text-[#00704A]' },
  cancelled: { label: 'Cancelled', className: 'bg-[#ffdad6] text-[#ba1a1a]' },
};

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * The operations board: every order, its courier and who closed it.
 *
 * This is where dispatch is actually run from — an admin reads the queue and puts a named
 * rider on a delivery, which the buyer then sees in their tracker.
 */
export const AdminOrdersBoard: React.FC<AdminOrdersBoardProps> = ({ onShowToast }) => {
  const [filter, setFilter] = useState('all');
  const [rows, setRows] = useState<AdminOrderRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(
    async (status: string) => {
      setIsLoading(true);
      setError('');
      try {
        const data = await api.getAdminOrders(status);
        setRows(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load the order board');
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const startAssign = (row: AdminOrderRow) => {
    setEditingId(row.id);
    setRiderName(row.riderName || '');
    setRiderPhone(row.riderPhone || '');
    setError('');
  };

  const handleAssign = async (event: React.FormEvent, orderId: string) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      await api.assignAdminRider(orderId, {
        riderName: riderName.trim(),
        riderPhone: riderPhone.trim(),
      });
      // The board is the record of who is riding, so it is updated from the server reply
      // rather than from the form.
      await load(filter);
      setEditingId(null);
      onShowToast(`${riderName.trim()} is now on this delivery`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign the rider');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-[#1A242D] dark:text-white">Dispatch & delivery</h3>
          <p className="text-[11px] text-[#5A6872] dark:text-slate-400">
            Assign a rider to any order, and see who confirmed each delivery.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(filter)}
          disabled={isLoading}
          className="flex items-center gap-1.5 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#111D27] px-3 py-1.5 text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8] hover:border-[#0B3B60] disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((entry) => (
          <button
            key={entry.value}
            type="button"
            onClick={() => setFilter(entry.value)}
            className={`rounded-full px-3 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ${
              filter === entry.value
                ? 'bg-[#0B3B60] text-white'
                : 'bg-[#F4F6F8] dark:bg-[#111D27] text-[#42474e] dark:text-slate-300 hover:bg-[#E3E9EF] dark:hover:bg-[#1E2E3D]'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded border border-[#ffdad6] bg-[#ffdad6]/40 p-3 text-xs font-semibold text-[#ba1a1a]">
          {error}
        </div>
      )}

      {isLoading && rows.length === 0 ? (
        <div className="rounded border border-[#E7ECF0] dark:border-[#1E2E3D] p-8 text-center text-xs text-[#5A6872] dark:text-slate-400">
          Loading the order board…
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded border border-[#E7ECF0] dark:border-[#1E2E3D] p-8 text-center text-xs text-[#5A6872] dark:text-slate-400">
          No orders in this view.
        </div>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => {
            const status = STATUS_STYLES[row.orderStatus] || {
              label: row.orderStatus,
              className: 'bg-[#F4F6F8] text-[#42474e]',
            };
            return (
              <div
                key={row.id}
                className="rounded-lg border border-[#E7ECF0] dark:border-[#1E2E3D] bg-white dark:bg-[#0F1B26] p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8]">
                        {row.trackingNumber || row.id}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${status.className}`}>
                        {status.label}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5A6872] dark:text-slate-400">
                      <span className="font-semibold text-[#1A242D] dark:text-slate-200">
                        {row.recipientName || 'Recipient not recorded'}
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3 h-3" aria-hidden="true" />
                        {row.destinationId}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {when(row.createdAt)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[#5A6872] dark:text-slate-400">
                      {row.riderName ? (
                        <span className="flex items-center gap-1">
                          <Truck className="w-3 h-3 text-[#00875A]" aria-hidden="true" />
                          <span className="font-semibold text-[#1A242D] dark:text-slate-200">{row.riderName}</span>
                          {row.riderPhone && (
                            <span className="flex items-center gap-0.5">
                              <Phone className="w-3 h-3" aria-hidden="true" />
                              +232 {row.riderPhone}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span>No rider assigned yet</span>
                      )}
                      {row.deliveryConfirmedBy && (
                        <span className="ml-2 inline-flex items-center gap-1 font-semibold text-[#00704A]">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          Confirmed by {row.deliveryConfirmedBy}
                        </span>
                      )}
                    </div>
                  </div>

                  {editingId !== row.id && (
                    <button
                      type="button"
                      onClick={() => startAssign(row)}
                      className="flex items-center gap-1.5 rounded bg-[#0B3B60] hover:bg-[#002541] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      {row.riderName ? 'Replace rider' : 'Assign rider'}
                    </button>
                  )}
                </div>

                {editingId === row.id && (
                  <form
                    onSubmit={(event) => void handleAssign(event, row.id)}
                    className="mt-2 grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 border-t border-[#E7ECF0] dark:border-[#1E2E3D] pt-2"
                  >
                    <input
                      type="text"
                      value={riderName}
                      onChange={(event) => setRiderName(event.target.value)}
                      required
                      maxLength={120}
                      placeholder="Rider name"
                      aria-label="Rider name"
                      className="h-8 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] px-2 text-xs text-[#1A242D] dark:text-slate-100 focus:outline-none focus:border-[#0B3B60]"
                    />
                    <input
                      type="tel"
                      value={riderPhone}
                      onChange={(event) => setRiderPhone(event.target.value)}
                      required
                      maxLength={40}
                      placeholder="Rider phone (e.g. 076 123 456)"
                      aria-label="Rider phone number"
                      className="h-8 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#0E1720] px-2 text-xs text-[#1A242D] dark:text-slate-100 focus:outline-none focus:border-[#0B3B60]"
                    />
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="h-8 rounded bg-[#00875A] hover:bg-[#00704A] px-3 text-[11px] font-bold text-white disabled:opacity-50 cursor-pointer"
                    >
                      {isSaving ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="h-8 rounded border border-[#DCE1E5] dark:border-[#1E2E3D] px-3 text-[11px] font-bold text-[#42474e] dark:text-slate-300 hover:bg-[#F4F6F8] dark:hover:bg-[#1E2E3D] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
