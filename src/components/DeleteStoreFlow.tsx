import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Loader2, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { i18nKey, t } from '../lib/i18n';
import {
  STORE_BLOCKER_TEXT,
  STORE_DELETION_KEEPS,
  STORE_DELETION_REMOVES,
  storeBlockerTitle,
  type StoreDeletionBlocker,
} from '../lib/storeDeletion';

interface DeleteStoreFlowProps {
  storeName: string;
  /** Back to the store settings; nothing has changed. */
  onBack: () => void;
  onOpenOrders: () => void;
  onOpenWallet: () => void;
  /** The store is gone. `emailed`: a confirmation reached the owner's inbox. */
  onDeleted: (emailed: boolean) => void;
}

type Step = 'checking' | 'blocked' | 'explain';

const QUIET_BUTTON =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded border border-[#DCE1E5] bg-white px-3 font-bold text-[#0B3B60] hover:bg-slate-50 dark:border-[#1E2E3D] dark:bg-transparent dark:text-slate-100 dark:hover:bg-slate-800';

const BulletList: React.FC<{ title: string; items: string[] }> = ({ title, items }) => (
  <div className="space-y-1.5">
    <h4 className="font-bold text-[#0B3B60] dark:text-white">{title}</h4>
    <ul className="list-disc space-y-1 pl-5 leading-relaxed text-slate-600 marker:text-slate-400 dark:text-slate-300">
      {items.map((item) => (
        <li key={item}>{t(item)}</li>
      ))}
    </ul>
  </div>
);

/**
 * "Delete this store" in the store settings. Like deleting an account, it checks first and says
 * what to finish (an order, a reported problem, money in the wallet), then says what goes and what
 * stays, and deletes only once the owner has typed the store's name.
 */
export const DeleteStoreFlow: React.FC<DeleteStoreFlowProps> = ({ storeName, onBack, onOpenOrders, onOpenWallet, onDeleted }) => {
  const [step, setStep] = useState<Step>('checking');
  const [blockers, setBlockers] = useState<StoreDeletionBlocker[]>([]);
  const [typedName, setTypedName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    setStep('checking');
    setError(null);
    try {
      const found = await api.storeDeletionBlockers();
      setBlockers(found);
      setStep(found.length > 0 ? 'blocked' : 'explain');
    } catch {
      setError(i18nKey('We could not check your store. Please try again.'));
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const nameMatches = typedName.trim().toLowerCase() === storeName.trim().toLowerCase();

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!nameMatches || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.deleteMerchantStore(typedName);
      if (result.deleted) {
        onDeleted(result.emailed);
        return;
      }
      // An order may have come in since the first check.
      setBlockers(result.blockers);
      setStep('blocked');
    } catch {
      setError(i18nKey('We could not delete your store. Please try again.'));
    }
    setBusy(false);
  };

  const shortcut: Partial<Record<StoreDeletionBlocker['code'], { label: string; open: () => void }>> = {
    SALE_IN_PROGRESS: { label: t('See your orders'), open: onOpenOrders },
    MONEY_IN_WALLET: { label: t('Open your wallet'), open: onOpenWallet },
  };

  return (
    <section aria-labelledby="delete-store-title" className="max-w-xl space-y-4 text-xs">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          aria-label={t('Back')}
          className="-ml-2 grid h-10 w-10 place-items-center rounded-full text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-white/10"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <h3 id="delete-store-title" className="text-sm font-bold text-[#0B3B60] dark:text-white">
          {step === 'blocked' ? t('Finish these first') : t('Delete your store?')}
        </h3>
      </div>

      {error && (
        <p role="alert" className="rounded border border-rose-300 bg-rose-50 p-2.5 font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
          {t(error)}
        </p>
      )}

      {step === 'checking' &&
        (error ? (
          <button type="button" onClick={() => void check()} className={QUIET_BUTTON}>
            {t('Try again')}
          </button>
        ) : (
          <p role="status" className="flex items-center gap-2 py-4 text-slate-600 dark:text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            {t('Checking your orders and wallet…')}
          </p>
        ))}

      {step === 'blocked' && (
        <>
          <p className="leading-relaxed text-slate-600 dark:text-slate-300">
            {t('Your store cannot be deleted yet. Nothing has changed.')}
          </p>
          <ul className="divide-y divide-[#DCE1E5] border-y border-[#DCE1E5] dark:divide-[#1E2E3D] dark:border-[#1E2E3D]">
            {blockers.map((blocker) => (
              <li key={blocker.code} data-blocker={blocker.code} className="space-y-1 py-3">
                <p className="font-bold text-[#0B3B60] dark:text-white">{t(storeBlockerTitle(blocker), { count: blocker.count })}</p>
                <p className="leading-relaxed text-slate-600 dark:text-slate-300">{t(STORE_BLOCKER_TEXT[blocker.code].fix)}</p>
                {shortcut[blocker.code] && (
                  <button
                    type="button"
                    onClick={shortcut[blocker.code]!.open}
                    className="-mb-2 inline-flex min-h-10 items-center gap-0.5 font-bold text-[#00704A] hover:underline dark:text-[#8df7c1]"
                  >
                    {shortcut[blocker.code]!.label}
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void check()} className={QUIET_BUTTON}>
              {t('Check again')}
            </button>
            <button type="button" onClick={onBack} className={QUIET_BUTTON}>
              {t('Keep my store')}
            </button>
          </div>
        </>
      )}

      {step === 'explain' && (
        <form onSubmit={(event) => void confirm(event)} className="space-y-4">
          <p className="leading-relaxed text-slate-600 dark:text-slate-300">
            {t('This deletes {account} for good. It cannot be undone.', { account: storeName })}
          </p>
          <BulletList title={t('What is deleted')} items={STORE_DELETION_REMOVES} />
          <BulletList title={t('What stays')} items={STORE_DELETION_KEEPS} />
          <div className="space-y-1.5">
            <label htmlFor="delete-store-name" className="block leading-relaxed text-slate-700 dark:text-slate-200">
              {t('Type')} <strong className="select-all text-[#0B3B60] dark:text-white">{storeName}</strong> {t('to confirm')}
            </label>
            <input
              id="delete-store-name"
              value={typedName}
              onChange={(event) => setTypedName(event.target.value)}
              // On phones the bar along the bottom would otherwise cover it.
              onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'center' })}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className="h-11 w-full rounded border border-[#8a949e] bg-white px-3 text-base sm:text-sm dark:border-[#4A5A69] dark:bg-[#0E1720] dark:text-slate-100"
            />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="submit"
              disabled={!nameMatches || busy}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded bg-rose-700 px-4 font-bold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Trash2 className="h-4 w-4" aria-hidden="true" />}
              {busy ? t('Deleting…') : t('Delete permanently')}
            </button>
            <button type="button" onClick={onBack} disabled={busy} className={`${QUIET_BUTTON} min-h-11 disabled:opacity-40`}>
              {t('Keep my store')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
