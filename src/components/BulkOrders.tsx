import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2, Printer, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../services/api';
import {
  BULK_CHUNK,
  EMPTY_SUMMARY,
  addSummaries,
  chunk,
  ordersCsv,
  packingSlipsHtml,
  skippedByReason,
  type BulkAction,
  type BulkOrderFilter,
  type BulkOrderPage,
  type BulkOrderRow,
  type BulkSummary,
  type OrderView,
} from '../lib/bulkOrders';
import { describeFailure } from '../lib/describeFailure';
import { i18nKey, t } from '../lib/i18n';
import { BOX, Problem, actionButton } from './FeedbackForms';
import { SaleStatus } from './SaleTracking';

const PAGE_SIZE = 50;

const VIEWS: Array<[OrderView, string]> = [
  ['to_pack', i18nKey('To pack')],
  ['to_send', i18nKey('Ready to send')],
  ['on_the_way', i18nKey('On the way')],
  ['delivered', i18nKey('Delivered')],
  ['all', i18nKey('All orders')],
];

const money = (value: number) => `SLE ${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

interface BulkOrdersProps {
  isOpen: boolean;
  onClose: () => void;
  /** Orders moved on, so whatever lists them behind this screen should read them again. */
  onChanged?: () => void;
  storeName?: string;
}

/**
 * The seller's bulk order screen: filter by stage, date or search, tick many orders (or
 * every order that matches), then pack them, send them out, export them or print their
 * packing slips in one go. Each order is still checked on its own by the server.
 */
export const BulkOrders: React.FC<BulkOrdersProps> = ({ isOpen, onClose, onChanged, storeName }) => {
  const [filter, setFilter] = useState<BulkOrderFilter>({ view: 'to_pack', fromDay: '', toDay: '', q: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [list, setList] = useState<BulkOrderPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  // Rows the seller has seen on any page, so an export of a hand-picked selection has their details.
  const seen = useRef(new Map<string, BulkOrderRow>());

  const [courierOpen, setCourierOpen] = useState(false);
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const stopRequested = useRef(false);
  const [summary, setSummary] = useState<(BulkSummary & { stopped: boolean }) | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  // Searching waits for a pause in typing, so each letter is not a request.
  useEffect(() => {
    const timer = window.setTimeout(() => setFilter((current) => (current.q === search ? current : { ...current, q: search })), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const next = await api.listMerchantOrders(filter, { page, pageSize: PAGE_SIZE });
      next.rows.forEach((row) => seen.current.set(row.orderId, row));
      setList(next);
    } catch (error) {
      setLoadError(describeFailure(error, i18nKey('load your orders')));
    } finally {
      setLoading(false);
    }
  }, [filter, page]);

  useEffect(() => {
    if (isOpen) void load();
  }, [isOpen, load]);

  // A new filter is a new question: what was ticked under the old one no longer applies.
  const changeFilter = (change: Partial<BulkOrderFilter>) => {
    setFilter((current) => ({ ...current, ...change }));
    setPage(1);
    setSelected(new Set());
    setAllMatching(false);
    setSummary(null);
  };
  useEffect(() => {
    setPage(1);
    setSelected(new Set());
    setAllMatching(false);
  }, [filter.q]);

  if (!isOpen) return null;

  const rows = list?.rows ?? [];
  const total = list?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageIds = rows.map((row) => row.orderId);
  const pageAllTicked = pageIds.length > 0 && pageIds.every((id) => allMatching || selected.has(id));
  const selectedCount = allMatching ? Math.min(total, 5000) : selected.size;
  const running = progress !== null;

  const toggle = (orderId: string) => {
    if (allMatching) {
      // Unticking one order out of "all that match" turns the rest into a plain selection.
      setAllMatching(false);
      setSelected(new Set(pageIds.filter((id) => id !== orderId)));
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const togglePage = () => {
    if (pageAllTicked) {
      setAllMatching(false);
      setSelected((current) => {
        const next = new Set(current);
        pageIds.forEach((id) => next.delete(id));
        return next;
      });
    } else {
      setSelected((current) => new Set([...current, ...pageIds]));
    }
  };

  const clearSelection = () => {
    setSelected(new Set());
    setAllMatching(false);
  };

  /** The orders the seller picked, with their details: from the server when they picked every match. */
  const selectedRows = async (): Promise<BulkOrderRow[]> => {
    if (!allMatching) return [...selected].map((id) => seen.current.get(id)).filter((row): row is BulkOrderRow => Boolean(row));
    const everything = await api.listMerchantOrders(filter, { all: true, before: list?.asOf });
    everything.rows.forEach((row) => seen.current.set(row.orderId, row));
    return everything.rows;
  };

  const run = async (status: BulkAction, rider?: { name: string; phone: string }) => {
    setProblem('');
    setSummary(null);
    stopRequested.current = false;
    let result: BulkSummary = EMPTY_SUMMARY;
    let stopped = false;
    try {
      const ids = allMatching ? (await selectedRows()).map((row) => row.orderId) : [...selected];
      if (!ids.length) return;
      setProgress({ done: 0, total: ids.length });
      for (const part of chunk(ids, BULK_CHUNK)) {
        if (stopRequested.current) {
          stopped = true;
          break;
        }
        result = addSummaries(result, await api.bulkUpdateMerchantOrders(part, status, rider));
        setProgress({ done: result.results.length, total: ids.length });
      }
      setCourierOpen(false);
      clearSelection();
    } catch (error) {
      setProblem(error instanceof Error && error.message ? error.message : t('Could not update the orders. Please try again.'));
      stopped = result.results.length > 0;
    } finally {
      setProgress(null);
      if (result.results.length) {
        setSummary({ ...result, stopped });
        onChanged?.();
        void load();
      }
    }
  };

  const exportCsv = async () => {
    setProblem('');
    setBusy(true);
    try {
      const picked = await selectedRows();
      const blob = new Blob([ordersCsv(picked)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `abu-orders-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setProblem(describeFailure(error, i18nKey('load your orders')));
    } finally {
      setBusy(false);
    }
  };

  const printSlips = async () => {
    setProblem('');
    // Opened before the wait, while the tap still counts, so the browser does not block it.
    const win = window.open('', '_blank');
    if (!win) {
      setProblem(t('Your browser blocked the print window. Allow pop-ups for ABU and try again.'));
      return;
    }
    setBusy(true);
    try {
      const picked = await selectedRows();
      win.document.open();
      win.document.write(
        packingSlipsHtml(
          picked,
          {
            title: t('Packing slip'),
            deliverTo: t('Deliver to'),
            phone: t('Phone number'),
            payOnDelivery: t('Pay on Delivery'),
            paidOnline: t('Paid online'),
            total: t('Total'),
          },
          storeName,
        ),
      );
      win.document.close();
      win.focus();
      win.print();
    } catch (error) {
      win.close();
      setProblem(describeFailure(error, i18nKey('load your orders')));
    } finally {
      setBusy(false);
    }
  };

  const sendOut = () => {
    const rider = { name: riderName.trim(), phone: riderPhone.trim() };
    if (Boolean(rider.name) !== Boolean(rider.phone)) {
      setProblem(t('Add both the name and the phone number, or leave both empty.'));
      return;
    }
    void run('dispatched', rider.name ? rider : undefined);
  };

  const groups = summary ? skippedByReason(summary) : [];
  const trackingOf = (orderId: string) => seen.current.get(orderId)?.trackingNumber || orderId;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-orders-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-2 sm:p-4"
      onClick={running ? undefined : onClose}
    >
      <div
        className="flex max-h-[94svh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border-2 border-slate-200 bg-white text-xs shadow-2xl dark:border-[#0E446D] dark:bg-[#00223D]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 bg-[#002541] px-4 py-3 text-white">
          <h2 id="bulk-orders-title" className="text-sm font-black">
            {t('Process many orders')}
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading || running}
              aria-label={t('Refresh')}
              className="rounded-full bg-black/40 p-1.5 hover:bg-black/60 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={running}
              aria-label={t('Close')}
              className="rounded-full bg-black/40 p-1.5 hover:bg-black/60 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filters: the stage, a date range and a search box. */}
        <div className="space-y-2 border-b border-slate-200 p-3 dark:border-[#144b77]">
          <div className="flex flex-wrap gap-1.5">
            {VIEWS.map(([view, label]) => (
              <button
                key={view}
                type="button"
                disabled={running}
                onClick={() => changeFilter({ view })}
                aria-pressed={filter.view === view}
                className={`inline-flex h-8 items-center gap-1 rounded-full px-3 font-bold ${
                  filter.view === view
                    ? 'bg-[#0B3B60] text-white dark:bg-[#00875A]'
                    : 'border border-[#DCE1E5] bg-white text-[#1A242D] hover:bg-slate-50 dark:border-slate-700 dark:bg-transparent dark:text-slate-200'
                }`}
              >
                {t(label)}
                {list ? ` (${list.counts[view] ?? 0})` : ''}
              </button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                disabled={running}
                aria-label={t('Search')}
                placeholder={t('Search tracking number, buyer, phone or item')}
                className={`${BOX} pl-8`}
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="whitespace-nowrap">{t('Order date from')}</span>
              <input
                type="date"
                value={filter.fromDay}
                disabled={running}
                onChange={(event) => changeFilter({ fromDay: event.target.value })}
                className={BOX}
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="whitespace-nowrap">{t('Order date to')}</span>
              <input
                type="date"
                value={filter.toDay}
                disabled={running}
                onChange={(event) => changeFilter({ toDay: event.target.value })}
                className={BOX}
              />
            </label>
          </div>
        </div>

        {/* What is ticked, and the offer to tick every order that matches. */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-[#f5faff] px-3 py-2 dark:border-[#144b77] dark:bg-[#152738]">
          <label className="flex min-h-9 cursor-pointer items-center gap-2 font-bold text-[#1A242D] dark:text-slate-100">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={pageAllTicked}
              disabled={running || !rows.length}
              onChange={togglePage}
            />
            {t('Select this page')}
          </label>
          <span className="text-slate-600 dark:text-slate-300">
            {total === 1 ? t('1 order') : t('{count} orders', { count: total })}
          </span>
          {pageAllTicked && !allMatching && total > pageIds.length && (
            <span className="text-slate-700 dark:text-slate-200">
              {t('All {count} orders on this page are selected.', { count: pageIds.length })}{' '}
              <button type="button" onClick={() => setAllMatching(true)} className="font-bold text-[#0B3B60] underline dark:text-[#8df7c1]">
                {t('Select all {count} that match', { count: total })}
              </button>
            </span>
          )}
          {allMatching && (
            <span className="text-slate-700 dark:text-slate-200">
              {t('All {count} matching orders are selected.', { count: selectedCount })}
              {list?.truncated ? ` ${t('Only the first {count} matching orders are included.', { count: 5000 })}` : ''}
            </span>
          )}
          {selectedCount > 0 && !allMatching && (
            <span className="font-bold text-[#00875A] dark:text-[#8df7c1]">{t('{count} selected', { count: selectedCount })}</span>
          )}
          {selectedCount > 0 && (
            <button type="button" onClick={clearSelection} disabled={running} className="font-bold text-[#0B3B60] underline dark:text-[#38BDF8]">
              {t('Clear selection')}
            </button>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loadError ? (
            <div className="p-3">
              <Problem>{loadError}</Problem>
            </div>
          ) : !list && loading ? (
            <div className="grid place-items-center py-12 text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            </div>
          ) : rows.length === 0 ? (
            <p className="px-3 py-10 text-center text-slate-500 dark:text-slate-400">{t('No orders match.')}</p>
          ) : (
            <ul className="divide-y divide-[#DCE1E5] dark:divide-[#1E2E3D]">
              {rows.map((row) => {
                const ticked = allMatching || selected.has(row.orderId);
                return (
                  <li key={row.orderId}>
                    <label className={`flex cursor-pointer items-start gap-3 px-3 py-2.5 ${ticked ? 'bg-[#f2fbf6] dark:bg-[#06301f]' : ''}`}>
                      <input
                        type="checkbox"
                        className="mt-0.5 h-5 w-5 shrink-0"
                        checked={ticked}
                        disabled={running}
                        onChange={() => toggle(row.orderId)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words font-bold text-[#1A242D] dark:text-slate-100">
                          {row.itemsSummary} × {row.quantity}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                          {row.trackingNumber || row.orderId} · {row.recipientName || t('Buyer')} ·{' '}
                          {new Date(row.createdAt).toLocaleDateString()}
                          {row.destinationName ? ` · ${row.destinationName}` : ''}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="font-bold text-[#00875A] dark:text-[#8df7c1]">{money(row.totalSLE)}</span>
                        <SaleStatus sale={row} />
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {pages > 1 && (
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 dark:border-[#144b77]">
            <button
              type="button"
              disabled={page <= 1 || loading || running}
              onClick={() => setPage(page - 1)}
              className="h-8 rounded border border-[#DCE1E5] px-3 font-bold disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
            >
              {t('Previous page')}
            </button>
            <span className="text-slate-600 dark:text-slate-300">{t('Page {page} of {pages}', { page, pages })}</span>
            <button
              type="button"
              disabled={page >= pages || loading || running}
              onClick={() => setPage(page + 1)}
              className="h-8 rounded border border-[#DCE1E5] px-3 font-bold disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
            >
              {t('Next page')}
            </button>
          </div>
        )}

        {/* What happened last time, and the actions for what is ticked now. */}
        <div className="space-y-2 border-t border-slate-200 p-3 dark:border-[#144b77]">
          {summary && (
            <div className="rounded border border-[#DCE1E5] bg-[#f5faff] p-2.5 text-[#1A242D] dark:border-[#1E2E3D] dark:bg-[#152738] dark:text-slate-100">
              <p className="font-bold">
                {t('{updated} updated, {unchanged} already done, {skipped} skipped.', {
                  updated: summary.updated,
                  unchanged: summary.unchanged,
                  skipped: summary.skipped,
                })}
              </p>
              {summary.stopped && <p className="mt-1">{t('Stopped before the end. The rest were not changed.')}</p>}
              {groups.length > 0 && (
                <ul className="mt-1.5 space-y-1">
                  {groups.map((group) => (
                    <li key={group.reason}>
                      <span className="font-semibold">
                        {group.orderIds.length} × {group.reason}
                      </span>
                      <span className="block break-words text-[11px] text-slate-500 dark:text-slate-400">
                        {group.orderIds.slice(0, 8).map(trackingOf).join(', ')}
                        {group.orderIds.length > 8 ? ' …' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {problem && <Problem>{problem}</Problem>}

          {progress ? (
            <div className="space-y-1.5">
              <p className="font-bold text-[#1A242D] dark:text-slate-100">
                {t('Updating {done} of {total} orders…', { done: progress.done, total: progress.total })}
              </p>
              <div className="h-2 overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full bg-[#00875A] transition-all"
                  style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
                />
              </div>
              <button type="button" onClick={() => (stopRequested.current = true)} className={`${actionButton('quiet')} max-w-32`}>
                {t('Stop')}
              </button>
            </div>
          ) : courierOpen ? (
            <div className="space-y-2">
              <p className="text-slate-700 dark:text-slate-300">
                {t('Who is carrying it? Leave this empty if you are delivering it yourself.')}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  value={riderName}
                  onChange={(event) => setRiderName(event.target.value)}
                  maxLength={120}
                  aria-label={t('Courier name')}
                  placeholder={t('Name')}
                  className={BOX}
                />
                <input
                  value={riderPhone}
                  onChange={(event) => setRiderPhone(event.target.value)}
                  maxLength={40}
                  type="tel"
                  aria-label={t('Courier phone')}
                  placeholder={t('Phone number')}
                  className={BOX}
                />
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={sendOut} className={actionButton('green')}>
                  {t('It’s on the way')} ({selectedCount})
                </button>
                <button type="button" onClick={() => setCourierOpen(false)} className={`${actionButton('quiet')} max-w-28`}>
                  {t('Cancel')}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <button
                  type="button"
                  disabled={!selectedCount || busy}
                  onClick={() => void run('packed')}
                  className={actionButton('green')}
                >
                  {t('Mark as packed')}
                </button>
                <button
                  type="button"
                  disabled={!selectedCount || busy}
                  onClick={() => {
                    setProblem('');
                    setCourierOpen(true);
                  }}
                  className={actionButton('navy')}
                >
                  {t('Send it out')}
                </button>
                <button type="button" disabled={!selectedCount || busy} onClick={() => void exportCsv()} className={actionButton('quiet')}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {t('Export CSV')}
                </button>
                <button type="button" disabled={!selectedCount || busy} onClick={() => void printSlips()} className={actionButton('quiet')}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  {t('Print packing slips')}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('Delivery is still confirmed one order at a time, with the buyer’s delivery key.')}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default BulkOrders;
