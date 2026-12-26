import React, { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, Send, X } from 'lucide-react';
import { api, type SellerWithdrawal } from '../services/api';
import { formatMoney } from '../lib/westAfrica';

type Filter = SellerWithdrawal['status'];

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'pending', label: 'To send' },
  { value: 'sending', label: 'With Anbarr Pay' },
  { value: 'paid', label: 'Sent' },
  { value: 'failed', label: 'Anbarr Pay could not send' },
  { value: 'rejected', label: 'Turned down' },
];

const DESTINATION: Record<SellerWithdrawal['destination'], string> = {
  anbarr: 'Anbarr Pay',
  orange: 'Orange Money',
  afrimoney: 'Afrimoney',
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';

/**
 * Sellers' requests to move money out of their ABU wallet. With automatic payouts on, Anbarr Pay
 * sends them straight away and only the ones it could not take wait here. Staff can send one
 * through Anbarr Pay again, or send the money by hand from ABU's Anbarr Pay account and mark it
 * sent with the transfer reference. Turning one down puts the money back in the seller's wallet.
 */
export const AdminWithdrawals: React.FC<{ onShowToast: (msg: string) => void }> = ({ onShowToast }) => {
  const [filter, setFilter] = useState<Filter>('pending');
  const [rows, setRows] = useState<SellerWithdrawal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [mode, setMode] = useState<'paid' | 'rejected'>('paid');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const load = useCallback(async (status: Filter) => {
    setLoading(true);
    setError('');
    try {
      setRows(await api.getAdminWithdrawals(status));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load withdrawals');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const open = (id: string, next: 'paid' | 'rejected') => {
    setOpenId(id);
    setMode(next);
    setText('');
  };

  const save = async (row: SellerWithdrawal) => {
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      await api.decideAdminWithdrawal(
        row.id,
        mode === 'paid' ? { status: 'paid', reference: text.trim() } : { status: 'rejected', note: text.trim() },
      );
      onShowToast(mode === 'paid' ? 'Marked as sent. The seller was told.' : 'Turned down. The money is back in their wallet.');
      setOpenId(null);
      await load(filter);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not update the withdrawal');
    } finally {
      setSaving(false);
    }
  };

  const sendWithAnbarr = async (row: SellerWithdrawal) => {
    if (sendingId) return;
    setSendingId(row.id);
    try {
      const after = await api.sendAdminWithdrawal(row.id);
      onShowToast(
        after.status === 'paid' ? 'Sent to the seller\'s Anbarr Pay wallet.'
          : after.status === 'sending' ? 'Anbarr Pay is sending it now.'
            : after.status === 'failed' ? 'Anbarr Pay could not send it. The money is back in the seller\'s wallet.'
              : `Anbarr Pay did not take it: ${after.failureReason || 'try again later'}`,
      );
      await load(filter);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Could not send it through Anbarr Pay');
    } finally {
      setSendingId(null);
    }
  };

  const total = rows.reduce((sum, row) => sum + row.amountSLE, 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setFilter(option.value)}
            className={`rounded-full px-3 py-1.5 text-xs font-bold ${
              filter === option.value
                ? 'bg-[#0B3B60] text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {option.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => load(filter)}
          className="ml-auto inline-flex items-center gap-1 text-xs font-bold text-[#0B3B60] dark:text-[#38BDF8]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {filter === 'pending' && rows.length > 0 && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {rows.length} request{rows.length === 1 ? '' : 's'}, {formatMoney(total, 'SLE')} in all. Send each one through
          Anbarr Pay, or send it by hand from ABU's Anbarr Pay account and mark it sent with the transfer reference.
        </p>
      )}

      {error && <p className="text-sm font-bold text-rose-700">{error}</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
          Nothing here.
        </p>
      )}

      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.id} className="rounded-lg border border-[#E7ECF0] bg-white p-3 text-sm dark:border-[#1E2E3D] dark:bg-[#0A1520]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-base font-extrabold tabular-nums">{formatMoney(row.amountSLE, 'SLE')}</p>
                <p className="font-bold">
                  {DESTINATION[row.destination]} · <span className="select-all">{row.account}</span>
                </p>
                {row.accountName && <p className="text-xs text-slate-500">Name: {row.accountName}</p>}
                <p className="text-xs text-slate-500">
                  {row.sellerName || row.ownerId}, asked {when(row.createdAt)}
                </p>
                {row.status === 'paid' && (
                  <p className="text-xs text-emerald-700">Sent {when(row.decidedAt)}, reference {row.reference}</p>
                )}
                {row.status === 'rejected' && (
                  <p className="text-xs text-rose-700">Turned down {when(row.decidedAt)}: {row.note}</p>
                )}
                {row.status === 'pending' && row.payoutRequestedAt && (
                  <p className="text-xs text-amber-700">
                    Anbarr Pay did not take it{row.failureReason ? `: ${row.failureReason}` : ''}. It is asked again each day.
                  </p>
                )}
                {row.status === 'sending' && (
                  <p className="text-xs text-slate-500">Anbarr Pay payout {row.payoutId}, asked {when(row.payoutRequestedAt ?? null)}</p>
                )}
                {row.status === 'failed' && (
                  <p className="text-xs text-rose-700">
                    Anbarr Pay could not send it {when(row.decidedAt)}: {row.failureReason}. The money went back to the seller.
                  </p>
                )}
                {(row.payoutFeeSLE ?? 0) > 0 && (
                  <p className="text-xs text-slate-500">Cash-out fee {formatMoney(row.payoutFeeSLE ?? 0, 'SLE')}</p>
                )}
              </div>
              {row.status === 'pending' && openId !== row.id && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={sendingId === row.id}
                    onClick={() => sendWithAnbarr(row)}
                    className="inline-flex items-center gap-1 rounded bg-[#0B3B60] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" /> {sendingId === row.id ? 'Sending…' : 'Send with Anbarr Pay'}
                  </button>
                  <button
                    type="button"
                    onClick={() => open(row.id, 'paid')}
                    className="inline-flex items-center gap-1 rounded bg-[#00875A] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <Check className="h-3.5 w-3.5" /> Mark sent
                  </button>
                  <button
                    type="button"
                    onClick={() => open(row.id, 'rejected')}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-bold dark:border-slate-700"
                  >
                    <X className="h-3.5 w-3.5" /> Turn down
                  </button>
                </div>
              )}
            </div>
            {openId === row.id && (
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  autoFocus
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder={mode === 'paid' ? 'Transfer reference' : 'Reason the seller will read'}
                  maxLength={mode === 'paid' ? 120 : 500}
                  className="h-9 min-w-[12rem] flex-1 rounded border border-slate-300 px-2 text-sm dark:border-slate-700 dark:bg-[#0E1720]"
                />
                <button
                  type="button"
                  disabled={!text.trim() || saving}
                  onClick={() => save(row)}
                  className="rounded bg-[#0B3B60] px-3 text-xs font-bold text-white disabled:opacity-50"
                >
                  {mode === 'paid' ? 'Confirm sent' : 'Turn down'}
                </button>
                <button type="button" onClick={() => setOpenId(null)} className="px-2 text-xs font-bold text-slate-500">
                  Cancel
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};
