import React from 'react';
import { ArrowUpRight, Check, PackageOpen, Star, Truck, Wallet } from 'lucide-react';
import type { MerchantStoreProfile, SellerWallet } from '../services/api';
import { formatMoney } from '../lib/westAfrica';
import { t } from '../lib/i18n';

/**
 * The top of My Store: what needs doing now (orders to send, stock running out), the wallet,
 * and, until it is done, a short setup checklist. Modelled on the "jobs first" home screens
 * sellers know from other marketplaces.
 */

const tile =
  'flex min-h-[64px] flex-col items-start justify-between rounded-lg border bg-white p-2.5 text-left transition-colors hover:bg-slate-50 dark:bg-[#0E1720] dark:hover:bg-slate-800';

export const JobsStrip: React.FC<{
  toSend: number;
  lowStock: number;
  onOpenOrders: () => void;
  onOpenProducts: () => void;
}> = ({ toSend, lowStock, onOpenOrders, onOpenProducts }) => (
  <div className="grid grid-cols-2 gap-2">
    <button
      type="button"
      onClick={onOpenOrders}
      className={`${tile} ${toSend > 0 ? 'border-[#FF6600]' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'}`}
    >
      <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
        <Truck className="h-3.5 w-3.5" aria-hidden="true" />
        {t('Orders to send')}
      </span>
      <span className={`text-xl font-extrabold tabular-nums ${toSend > 0 ? 'text-[#FF6600]' : 'text-[#1A242D] dark:text-slate-100'}`}>
        {toSend}
      </span>
    </button>
    <button
      type="button"
      onClick={onOpenProducts}
      className={`${tile} ${lowStock > 0 ? 'border-amber-400' : 'border-[#DCE1E5] dark:border-[#1E2E3D]'}`}
    >
      <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
        <PackageOpen className="h-3.5 w-3.5" aria-hidden="true" />
        {t('Running low')}
      </span>
      <span className={`text-xl font-extrabold tabular-nums ${lowStock > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[#1A242D] dark:text-slate-100'}`}>
        {lowStock}
      </span>
    </button>
  </div>
);

export const WalletCard: React.FC<{ wallet: SellerWallet | null; onOpen: () => void }> = ({ wallet, onOpen }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#00875A] p-3 text-white">
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-[11px] font-bold text-white/80">
        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
        {t('Wallet balance')}
      </p>
      <p className="text-2xl font-extrabold tabular-nums">{wallet ? formatMoney(wallet.availableSLE, 'SLE') : '—'}</p>
      {wallet && wallet.onHoldSLE > 0 && (
        <p className="text-[11px] text-white/80">
          {t('Held until delivery')}: {formatMoney(wallet.onHoldSLE, 'SLE')}
        </p>
      )}
    </div>
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex h-9 items-center gap-1.5 rounded bg-white px-3 text-[12px] font-extrabold text-[#00875A] hover:bg-emerald-50"
    >
      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
      {t('Move money out')}
    </button>
  </div>
);

interface Step {
  done: boolean;
  label: string;
  open: () => void;
}

/** The setup steps a new store still has to take; empty once everything is done. */
export function setupSteps(
  store: Pick<MerchantStoreProfile, 'logo' | 'description' | 'tagline' | 'payoutPhone'>,
  onSale: number,
  hasSold: boolean,
  go: { settings: () => void; addProduct: () => void },
): Step[] {
  return [
    { done: Boolean(store.logo), label: t('Add a logo'), open: go.settings },
    { done: Boolean((store.description || store.tagline || '').trim()), label: t('Describe your store'), open: go.settings },
    { done: onSale >= 3, label: t('Put 3 products on sale'), open: go.addProduct },
    { done: Boolean((store.payoutPhone || '').trim()), label: t('Add a payout number'), open: go.settings },
    { done: hasSold, label: t('Make your first sale'), open: go.addProduct },
  ];
}

export const SetupChecklist: React.FC<{ steps: Step[] }> = ({ steps }) => {
  const done = steps.filter((step) => step.done).length;
  if (done === steps.length) return null;
  return (
    <div className="rounded-lg border border-[#DCE1E5] bg-white p-3 dark:border-[#1E2E3D] dark:bg-[#0E1720]">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-[#0B3B60] dark:text-white">
          <Star className="h-3.5 w-3.5 text-[#FF6600]" aria-hidden="true" />
          {t('Finish setting up: {done} of {total}', { done: String(done), total: String(steps.length) })}
        </p>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden="true">
        <div className="h-full rounded-full bg-[#00875A]" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        {steps.map((step) => (
          <li key={step.label}>
            <button
              type="button"
              onClick={step.open}
              disabled={step.done}
              className="flex w-full items-center gap-2 rounded px-1 py-1.5 text-left text-[12px] hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent dark:hover:bg-slate-800"
            >
              <span
                className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 ${
                  step.done ? 'border-[#00875A] bg-[#00875A] text-white' : 'border-slate-300 dark:border-slate-600'
                }`}
              >
                {step.done && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
              </span>
              <span className={step.done ? 'text-slate-400 line-through' : 'font-bold text-[#1A242D] dark:text-slate-100'}>
                {step.label}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};
