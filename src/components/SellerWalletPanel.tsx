import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowUpRight, Check, Clock, Loader2, RefreshCw, Wallet } from 'lucide-react';
import { api, type SellerWallet, type SellerWithdrawal, type WithdrawalDestination } from '../services/api';
import { formatMoney } from '../lib/westAfrica';
import { i18nKey, t } from '../lib/i18n';
import { startLiveFeed, type LiveState } from '../lib/walletLive';

const money = (value: number) => formatMoney(Number(value || 0), 'SLE');

const DESTINATIONS: Array<{ value: WithdrawalDestination; label: string; hint: string }> = [
  { value: 'anbarr', label: 'Anbarr Pay', hint: i18nKey('Phone number or email your Anbarr Pay wallet uses') },
  { value: 'orange', label: 'Orange Money', hint: i18nKey('Orange Money number') },
  { value: 'afrimoney', label: 'Afrimoney', hint: i18nKey('Afrimoney number') },
];

const destinationLabel = (value: WithdrawalDestination) =>
  DESTINATIONS.find((d) => d.value === value)?.label || value;

const STATUS_STYLES: Record<SellerWithdrawal['status'], string> = {
  pending: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  sending: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  failed: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200',
  paid: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200',
  rejected: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200',
};

const STATUS_LABEL: Record<SellerWithdrawal['status'], string> = {
  pending: i18nKey('On its way'),
  sending: i18nKey('On its way'),
  failed: i18nKey('Not sent'),
  paid: i18nKey('Sent'),
  rejected: i18nKey('Not sent'),
};

const fieldClass =
  'h-10 w-full rounded border border-slate-300 bg-white px-3 text-sm text-[#1A242D] focus:border-[#0B3B60] focus:ring-2 focus:ring-[#0B3B60]/20 dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100';

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * What ABU owes a seller or an artisan: money DealGuard released after a delivery or a job,
 * which they can move to their Anbarr Pay wallet, Orange Money or Afrimoney.
 */
export const SellerWalletPanel: React.FC<{
  payoutProvider?: string;
  payoutPhone?: string;
  onMessage?: (message: string) => void;
}> = ({ payoutProvider, payoutPhone, onMessage }) => {
  const [wallet, setWallet] = useState<SellerWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [destination, setDestination] = useState<WithdrawalDestination>(
    payoutProvider === 'afrimoney' ? 'afrimoney' : payoutProvider === 'orange' ? 'orange' : 'anbarr',
  );
  const [account, setAccount] = useState(payoutPhone || '');
  const [accountName, setAccountName] = useState('');
  const [amount, setAmount] = useState('');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const [linking, setLinking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setWallet(await api.getSellerWallet());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('Could not load your wallet'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The balance moves by itself: the server sends the wallet again whenever money in it moves.
  const [live, setLive] = useState<LiveState>('connecting');
  const [change, setChange] = useState<number | null>(null);
  const shown = useRef<number | null>(null);
  useEffect(() => {
    const feed = startLiveFeed<SellerWallet>({
      open: (signal) => api.openSellerWalletStream(signal),
      read: () => api.getSellerWallet(),
      onData: (next) => {
        setWallet(next);
        setLoadError('');
      },
      onState: setLive,
    });
    return () => feed.stop();
  }, []);

  // A short "+SLE 500" or "−SLE 200" beside the balance when it moves while the page is open.
  useEffect(() => {
    if (!wallet) return;
    const before = shown.current;
    shown.current = wallet.availableSLE;
    if (before === null || before === wallet.availableSLE) return;
    setChange(Math.round((wallet.availableSLE - before) * 100) / 100);
    const timer = window.setTimeout(() => setChange(null), 5000);
    return () => window.clearTimeout(timer);
  }, [wallet?.availableSLE]);

  const link = wallet?.anbarrLink ?? null;
  const linkApproved = link?.status === 'approved';
  const linkPending = link?.status === 'pending';

  // While the request waits in the seller's Anbarr Pay app, check now and then for their answer.
  useEffect(() => {
    if (!linkPending) return;
    const timer = window.setInterval(() => {
      api.getSellerWallet().then(setWallet).catch(() => undefined);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [linkPending]);

  const connectAnbarr = async () => {
    if (linking) return;
    setFormError('');
    if (!account.trim()) return setFormError(t('Enter where to send the money.'));
    setLinking(true);
    try {
      const next = await api.connectSellerAnbarrWallet(account.trim());
      setWallet((current) => (current ? { ...current, anbarrLink: next } : current));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t('Could not send your request'));
    } finally {
      setLinking(false);
    }
  };

  const disconnectAnbarr = async () => {
    if (linking) return;
    setFormError('');
    setLinking(true);
    try {
      const next = await api.disconnectSellerAnbarrWallet();
      setWallet((current) => (current ? { ...current, anbarrLink: next } : current));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t('Could not send your request'));
    } finally {
      setLinking(false);
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!wallet || sending) return;
    setFormError('');
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return setFormError(t('Enter how much to send.'));
    if (value < wallet.minWithdrawalSLE) {
      return setFormError(t('The smallest amount you can send is {amount}.', { amount: money(wallet.minWithdrawalSLE) }));
    }
    if (value > wallet.availableSLE) return setFormError(t('That is more than your wallet holds.'));
    if (destination !== 'anbarr' && !account.trim()) return setFormError(t('Enter where to send the money.'));
    setSending(true);
    try {
      // An Anbarr Pay withdrawal goes to the wallet the seller approved; ABU ignores what is typed.
      const result = await api.requestSellerWithdrawal({
        amountSLE: value,
        destination,
        account: destination === 'anbarr' ? '' : account,
        accountName: destination === 'anbarr' ? '' : accountName,
      });
      setWallet(result.wallet);
      if (result.withdrawal.status === 'failed') {
        // Anbarr Pay turned the number or wallet down; the money is already back in the wallet.
        setFormError(result.withdrawal.failureReason || t('Could not send your request'));
        return;
      }
      setAmount('');
      onMessage?.(t('Request sent. We will tell you when the money is on its way.'));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t('Could not send your request'));
    } finally {
      setSending(false);
    }
  };

  if (loading && !wallet) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> {t('Loading your wallet…')}
      </div>
    );
  }

  if (loadError && !wallet) {
    return (
      <div className="rounded-lg border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100">
        <p className="flex items-center gap-2 font-bold">
          <AlertCircle className="h-4 w-4" /> {loadError}
        </p>
        <button type="button" onClick={load} className="mt-2 inline-flex items-center gap-1 font-bold underline">
          <RefreshCw className="h-3.5 w-3.5" /> {t('Try again')}
        </button>
      </div>
    );
  }

  if (!wallet) return null;
  const hint = DESTINATIONS.find((d) => d.value === destination)?.hint || '';

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-[#00875A] p-4 text-white">
        <p className="flex items-center gap-2 text-xs font-bold text-white/80">
          <Wallet className="h-4 w-4" /> {t('Wallet balance')}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-2">
          <span className="text-3xl font-extrabold tabular-nums">{money(wallet.availableSLE)}</span>
          {change !== null && (
            <span
              role="status"
              className={`rounded px-1.5 py-0.5 text-xs font-bold tabular-nums ${change > 0 ? 'bg-white/20' : 'bg-black/20'}`}
            >
              {change > 0 ? '+' : '−'}
              {money(Math.abs(change))}
            </span>
          )}
        </p>
        {live === 'live' && (
          <p className="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-white/70">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden="true" />
            {t('Updates live')}
          </p>
        )}
        <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="text-white/60">{t('Held by DealGuard')}</p>
            <p className="font-bold tabular-nums">{money(wallet.onHoldSLE)}</p>
          </div>
          <div>
            <p className="text-white/60">{t('On its way to you')}</p>
            <p className="font-bold tabular-nums">{money(wallet.pendingSLE + (wallet.sendingSLE || 0))}</p>
          </div>
          <div>
            <p className="text-white/60">{t('Sent to you')}</p>
            <p className="font-bold tabular-nums">{money(wallet.withdrawnSLE)}</p>
          </div>
        </div>
      </div>

      <p className="text-xs text-slate-600 dark:text-slate-400">
        {t('Money paid with Anbarr Pay lands here once the order is delivered or the job is done. Move it out whenever you like.')}
      </p>

      <form
        onSubmit={submit}
        className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#0E1720]"
      >
        <p className="font-extrabold text-[#1A242D] dark:text-slate-100">{t('Move money out')}</p>
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={t('Send to')}>
          {DESTINATIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={destination === option.value}
              onClick={() => setDestination(option.value)}
              className={`min-h-10 min-w-0 rounded border px-1 py-1.5 text-xs font-bold leading-tight transition-colors [overflow-wrap:anywhere] sm:text-sm ${
                destination === option.value
                  ? 'border-[#0B3B60] bg-[#0B3B60] text-white dark:border-[#00875A] dark:bg-[#00875A]'
                  : 'border-slate-300 bg-white text-[#1A242D] hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-200'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {destination === 'anbarr' && linkApproved && link ? (
          <div className="flex items-center gap-2 rounded border border-emerald-300 bg-emerald-50 p-3 text-sm dark:border-emerald-700 dark:bg-emerald-950/40">
            <Check className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold text-[#1A242D] dark:text-slate-100">{link.handle}</p>
              {link.name && <p className="truncate text-xs text-slate-600 dark:text-slate-300">{link.name}</p>}
            </div>
            <button
              type="button"
              onClick={() => void disconnectAnbarr()}
              disabled={linking}
              className="h-8 shrink-0 rounded border border-slate-300 px-2 text-xs font-bold disabled:opacity-50 dark:border-slate-700"
            >
              {t('Remove')}
            </button>
          </div>
        ) : destination === 'anbarr' && linkPending ? (
          <div className="flex items-center gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950/40" role="status">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-700 dark:text-amber-300" />
            <p className="min-w-0 flex-1 font-bold text-amber-900 dark:text-amber-100">{t('Approve in your Anbarr Pay app with your PIN')}</p>
            <button
              type="button"
              onClick={() => void disconnectAnbarr()}
              disabled={linking}
              className="h-8 shrink-0 rounded border border-slate-300 px-2 text-xs font-bold disabled:opacity-50 dark:border-slate-700"
            >
              {t('Cancel')}
            </button>
          </div>
        ) : (
          <>
            <label className="block text-sm">
              <span className="mb-1 block font-bold">{t(hint)}</span>
              <input
                value={account}
                onChange={(event) => setAccount(event.target.value)}
                maxLength={120}
                inputMode={destination === 'anbarr' ? 'email' : 'tel'}
                autoComplete={destination === 'anbarr' ? 'email' : 'tel'}
                className={fieldClass}
              />
            </label>
            {destination === 'anbarr' ? (
              <button
                type="button"
                onClick={() => void connectAnbarr()}
                disabled={linking}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded border border-[#0B3B60] font-bold text-[#0B3B60] disabled:opacity-50 dark:border-slate-500 dark:text-slate-100"
              >
                {linking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}
                {t('Send to my Anbarr Pay app')}
              </button>
            ) : (
              <label className="block text-sm">
                <span className="mb-1 block font-bold">{t('Name on the account (optional)')}</span>
                <input value={accountName} onChange={(event) => setAccountName(event.target.value)} maxLength={120} className={fieldClass} />
              </label>
            )}
          </>
        )}
        <label className="block text-sm">
          <span className="mb-1 block font-bold">{t('Amount (SLE)')}</span>
          <div className="flex gap-2">
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ''))}
              inputMode="decimal"
              placeholder={String(wallet.minWithdrawalSLE)}
              className={fieldClass}
            />
            <button
              type="button"
              onClick={() => setAmount(String(wallet.availableSLE))}
              disabled={wallet.availableSLE <= 0}
              className="h-10 shrink-0 rounded border border-slate-300 px-3 text-sm font-bold disabled:opacity-50 dark:border-slate-700"
            >
              {t('All')}
            </button>
          </div>
        </label>
        {formError && (
          <p className="flex items-center gap-1.5 text-sm font-bold text-rose-700 dark:text-rose-300" role="alert">
            <AlertCircle className="h-4 w-4 shrink-0" /> {formError}
          </p>
        )}
        <button
          type="submit"
          disabled={sending || wallet.availableSLE < wallet.minWithdrawalSLE || (destination === 'anbarr' && !linkApproved)}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded bg-[#00875A] font-extrabold text-white transition-colors hover:bg-[#007049] disabled:opacity-50"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />}
          {t('Send to {where}', { where: destinationLabel(destination) })}
        </button>
        {wallet.availableSLE < wallet.minWithdrawalSLE && (
          <p className="text-xs text-slate-500">
            {t('You can move money out once your wallet has at least {amount}.', { amount: money(wallet.minWithdrawalSLE) })}
          </p>
        )}
      </form>

      {wallet.withdrawals.length > 0 && (
        <section>
          <h3 className="mb-2 font-extrabold text-[#1A242D] dark:text-slate-100">{t('Your requests')}</h3>
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-[#0E1720]">
            {wallet.withdrawals.map((w) => (
              <li key={w.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-bold tabular-nums">{money(w.amountSLE)}</p>
                  <p className="truncate text-xs text-slate-500">
                    {destinationLabel(w.destination)} · {w.account} · {shortDate(w.createdAt)}
                  </p>
                  {w.status === 'paid' && w.reference && (
                    <p className="text-xs text-slate-500">{t('Reference: {ref}', { ref: w.reference })}</p>
                  )}
                  {w.status === 'rejected' && w.note && <p className="text-xs text-rose-700 dark:text-rose-300">{w.note}</p>}
                  {w.status === 'failed' && w.failureReason && (
                    <p className="text-xs text-rose-700 dark:text-rose-300">{w.failureReason}</p>
                  )}
                </div>
                <span className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-xs font-bold ${STATUS_STYLES[w.status]}`}>
                  {w.status === 'pending' || w.status === 'sending' ? <Clock className="h-3 w-3" /> : w.status === 'paid' ? <Check className="h-3 w-3" /> : null}
                  {t(STATUS_LABEL[w.status])}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="mb-2 font-extrabold text-[#1A242D] dark:text-slate-100">{t('Money in')}</h3>
        {wallet.credits.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-500 dark:border-slate-700">
            {t('Nothing yet.')}
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-[#0E1720]">
            {wallet.credits.map((credit) => (
              <li key={`${credit.orderId}-${credit.sellerId}`} className="flex items-center justify-between gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-bold">{credit.trackingNumber}</p>
                  <p className="text-xs text-slate-500">{shortDate(credit.createdAt)}</p>
                </div>
                <span className="shrink-0 font-bold tabular-nums text-emerald-700 dark:text-emerald-400">+{money(credit.amountSLE)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
