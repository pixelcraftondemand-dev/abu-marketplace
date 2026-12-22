import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Phone, RefreshCw, Truck } from 'lucide-react';
import { api, type AdminOrderRow } from '../services/api';
import { formatMoney } from '../lib/westAfrica';
import { BOX, Problem, actionButton, useSend } from './FeedbackForms';
import { RiderLink } from './RiderLink';

interface AdminOrdersBoardProps {
  onShowToast: (msg: string) => void;
}

const FILTERS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All orders' },
  { value: 'placed', label: 'To pack' },
  { value: 'packed', label: 'Ready to go' },
  { value: 'in_transit', label: 'On the way' },
  { value: 'disputed', label: 'Reported' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

const AMBER = 'bg-[#FFF4E5] text-[#8a4b00] dark:bg-amber-950/40 dark:text-amber-200';
const BLUE = 'bg-[#eaf5ff] text-[#0B3B60] dark:bg-sky-950/40 dark:text-sky-200';
const GREEN = 'bg-[#F1FBF5] text-[#00704A] dark:bg-emerald-950/40 dark:text-emerald-200';
const RED = 'bg-[#ffdad6] text-[#ba1a1a] dark:bg-red-950/40 dark:text-red-300';

const STATUS: Record<string, { label: string; className: string }> = {
  placed: { label: 'Placed', className: AMBER },
  packed: { label: 'Packed', className: BLUE },
  in_transit: { label: 'On the way', className: BLUE },
  delivered: { label: 'Delivered', className: GREEN },
  completed: { label: 'Completed', className: GREEN },
  disputed: { label: 'Reported', className: RED },
  cancelled: { label: 'Cancelled', className: RED },
  refunded: { label: 'Refunded', className: RED },
};

const PAYMENT: Record<AdminOrderRow['payment'], string> = {
  cash: 'cash on delivery',
  waiting: 'not paid yet',
  held: 'held by DealGuard',
  paid: 'seller paid',
  refunded: 'given back',
};

const CONFIRMED_BY: Record<string, string> = { customer: 'the buyer', merchant: 'the seller', rider: 'the rider' };
const OPEN = ['placed', 'packed', 'in_transit'];

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * Every order: where it stands, where its money is, and who carries it.
 *
 * Dispatch runs from here. Staff name a rider for an order, which the buyer then sees in their
 * tracker, and send that rider the delivery's link.
 */
export const AdminOrdersBoard: React.FC<AdminOrdersBoardProps> = ({ onShowToast }) => {
  const [filter, setFilter] = useState('all');
  const [rows, setRows] = useState<AdminOrderRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (group: string) => {
    setIsLoading(true);
    setError('');
    try {
      setRows(await api.getAdminOrders(group));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the orders');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-extrabold text-[#1A242D] dark:text-white">Orders</h3>
        <button
          type="button"
          onClick={() => void load(filter)}
          disabled={isLoading}
          className="flex h-10 cursor-pointer items-center gap-1.5 rounded border border-[#DCE1E5] px-3 text-xs font-bold text-[#0B3B60] hover:border-[#0B3B60] disabled:opacity-50 dark:border-[#1E2E3D] dark:text-[#38BDF8]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((entry) => (
          <button
            key={entry.value}
            type="button"
            onClick={() => setFilter(entry.value)}
            aria-pressed={filter === entry.value}
            className={`cursor-pointer rounded-full px-3 py-2 text-xs font-bold transition-colors ${
              filter === entry.value
                ? 'bg-[#0B3B60] text-white'
                : 'bg-[#F4F6F8] text-[#41474d] hover:bg-[#E3E9EF] dark:bg-[#111D27] dark:text-slate-300 dark:hover:bg-[#1E2E3D]'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {error && <Problem>{error}</Problem>}

      {rows.length === 0 ? (
        !error && (
          <p className="rounded border border-[#E7ECF0] p-8 text-center text-sm text-[#5B6773] dark:border-[#1E2E3D] dark:text-slate-400">
            {isLoading ? 'Loading the orders…' : 'No orders here.'}
          </p>
        )
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <OrderRow
              key={row.id}
              row={row}
              onSaved={async (message) => {
                await load(filter);
                onShowToast(message);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const OrderRow: React.FC<{ row: AdminOrderRow; onSaved: (message: string) => Promise<void> }> = ({ row, onSaved }) => {
  const [editing, setEditing] = useState(false);
  const status = STATUS[row.orderStatus] || { label: row.orderStatus, className: BLUE };
  const open = OPEN.includes(row.orderStatus);

  return (
    <article className="space-y-2 rounded-lg border border-[#E7ECF0] bg-white p-3 text-xs text-[#41474d] dark:border-[#1E2E3D] dark:bg-[#0F1B26] dark:text-slate-300">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <strong className="text-sm text-[#0B3B60] dark:text-[#38BDF8]">{row.trackingNumber || row.id}</strong>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${status.className}`}>{status.label}</span>
        </div>
        <span>
          <strong className="text-[#1A242D] dark:text-slate-100">{formatMoney(row.totalSLE, row.currency)}</strong>,{' '}
          {row.payment === 'cash' && !open ? 'cash' : PAYMENT[row.payment]}
        </span>
      </div>
      <p>
        <strong className="text-[#1A242D] dark:text-slate-200">{row.recipientName || 'No name'}</strong> in {row.destinationName}
        {row.phone && (
          <>
            {', '}
            <a href={`tel:${row.phone.replace(/[^\d+]/g, '')}`} className="font-bold text-[#0B3B60] underline dark:text-[#38BDF8]">
              {row.phone}
            </a>
          </>
        )}
        <span className="block text-[#5B6773] dark:text-slate-400">{when(row.createdAt)}</span>
      </p>

      {(row.riderName || open) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5">
            <Truck className="h-4 w-4 text-[#00875A]" aria-hidden="true" />
            {row.riderName ? (
              <>
                <strong className="text-[#1A242D] dark:text-slate-200">{row.riderName}</strong>
                {row.riderPhone && (
                  <a href={`tel:${row.riderPhone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-1 underline">
                    <Phone className="h-3 w-3" aria-hidden="true" />
                    {row.riderPhone}
                  </a>
                )}
              </>
            ) : (
              'No rider named'
            )}
          </p>
          {open && !editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="h-10 cursor-pointer rounded border border-[#0B3B60] px-3 font-bold text-[#0B3B60] hover:bg-[#eaf5ff] dark:border-[#2A3E50] dark:text-[#38BDF8] dark:hover:bg-[#1E2E3D]"
            >
              {row.riderName ? 'Change the rider' : 'Name a rider'}
            </button>
          )}
        </div>
      )}
      {row.deliveryConfirmedBy && (
        <p className="flex items-center gap-1.5 font-semibold text-[#00704A] dark:text-[#8df7c1]">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          Confirmed by {CONFIRMED_BY[row.deliveryConfirmedBy] || row.deliveryConfirmedBy}
        </p>
      )}

      {editing && (
        <RiderForm
          row={row}
          onSaved={async (name) => {
            setEditing(false);
            await onSaved(`${name} is carrying ${row.trackingNumber}`);
          }}
          onCancel={() => setEditing(false)}
        />
      )}
      {!editing && open && row.riderName && row.riderCode && (
        <RiderLink run={{ order: row.trackingNumber, code: row.riderCode }} riderPhone={row.riderPhone} />
      )}
    </article>
  );
};

const RiderForm: React.FC<{
  row: AdminOrderRow;
  onSaved: (name: string) => Promise<void>;
  onCancel: () => void;
}> = ({ row, onSaved, onCancel }) => {
  const [name, setName] = useState(row.riderName || '');
  const [phone, setPhone] = useState(row.riderPhone || '');
  const { sending, problem, send } = useSend('Could not save the rider. Please try again.');

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        void send(async () => {
          await api.assignAdminRider(row.id, { riderName: name.trim(), riderPhone: phone.trim() });
          await onSaved(name.trim());
        });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={120}
          placeholder="Rider’s name"
          aria-label="Rider name"
          className={BOX}
        />
        <input
          type="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          required
          maxLength={40}
          placeholder="Rider’s phone, 076 123 456"
          aria-label="Rider phone number"
          className={BOX}
        />
      </div>
      {problem && <Problem>{problem}</Problem>}
      <div className="flex gap-2">
        <button type="submit" disabled={sending} aria-busy={sending} className={actionButton('green')}>
          {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Save
        </button>
        <button type="button" onClick={onCancel} disabled={sending} className={`${actionButton('quiet')} max-w-28`}>
          Cancel
        </button>
      </div>
    </form>
  );
};
