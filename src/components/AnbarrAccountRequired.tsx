import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Download, ExternalLink, Loader2, Wallet } from 'lucide-react';
import { api, type AnbarrRequirement } from '../services/api';
import { t } from '../lib/i18n';

const fieldClass =
  'h-10 w-full rounded border border-slate-300 bg-white px-3 text-sm text-[#1A242D] focus:border-[#0B3B60] focus:ring-2 focus:ring-[#0B3B60]/20 dark:border-slate-700 dark:bg-[#0E1720] dark:text-slate-100';

/**
 * Where sellers get the Anbarr Pay app. The site installs as the app on phones, and the Play Store
 * and App Store listings are not live yet; switch this to the store page once they are.
 */
export const ANBARR_PAY_APP_URL = 'https://anbarrpay.com';

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Every seller of goods on ABU needs an Anbarr Pay account linked to ABU: their earnings are paid
 * into it, and ABU approves a store or a product only once it is linked. This card asks for the
 * account and waits while the seller approves the link in the Anbarr Pay app with their PIN. It
 * shows nothing once the account is linked or when the rule is off.
 */
export const AnbarrAccountRequired: React.FC<{ suggestedAccount?: string }> = ({ suggestedAccount }) => {
  const [state, setState] = useState<AnbarrRequirement | null>(null);
  const [account, setAccount] = useState(suggestedAccount || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setState(await api.getAnbarrRequirement());
    } catch {
      // The card is a reminder: if it cannot be read, the rest of the screen still works.
      setState(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pending = state?.anbarrLink?.status === 'pending';

  // While the request waits in the seller's Anbarr Pay app, check now and then for their answer.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => void load(), 8000);
    return () => window.clearInterval(timer);
  }, [pending, load]);

  if (!state || !state.required || state.linked) return null;

  const connect = async () => {
    if (busy) return;
    setError('');
    if (!account.trim()) return setError(t('Phone number or email your Anbarr Pay wallet uses'));
    setBusy(true);
    try {
      const anbarrLink = await api.connectSellerAnbarrWallet(account.trim());
      setState((current) => (current ? { ...current, anbarrLink } : current));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not send your request'));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const anbarrLink = await api.disconnectSellerAnbarrWallet();
      setState((current) => (current ? { ...current, anbarrLink } : current));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not send your request'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="anbarr-required-title"
      className={`space-y-2.5 rounded border p-3 text-xs ${
        state.hidden
          ? 'border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/40'
          : 'border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40'
      }`}
    >
      <h3 id="anbarr-required-title" className="flex items-center gap-2 text-sm font-extrabold text-[#1A242D] dark:text-slate-100">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        {t('Link your Anbarr Pay account')}
      </h3>
      <p className="text-[#2f4254] dark:text-slate-300">
        {t('Every seller on ABU needs an Anbarr Pay account. Your earnings are paid into it, and ABU approves your store or product once it is linked.')}
      </p>
      {state.hidden ? (
        <p className="font-bold text-rose-800 dark:text-rose-200">
          {t('Your listings are hidden from the shop until you link your Anbarr Pay account.')}
        </p>
      ) : (
        state.hideFrom && (
          <p className="font-bold text-amber-900 dark:text-amber-100">
            {t('Link it before {date}, or your listings will be hidden from the shop until you do.', { date: longDate(state.hideFrom) })}
          </p>
        )
      )}
      {!pending && (
        <a
          href={ANBARR_PAY_APP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded border-2 border-[#0B3B60] bg-white px-3 text-sm font-bold text-[#0B3B60] hover:bg-[#0B3B60]/5 dark:border-[#8df7c1] dark:bg-transparent dark:text-[#8df7c1] dark:hover:bg-[#8df7c1]/10"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t('Get the Anbarr Pay app')}
          <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
        </a>
      )}

      {pending ? (
        <div className="flex items-center gap-2 rounded border border-amber-300 bg-white p-3 text-sm dark:border-amber-700 dark:bg-[#0E1720]" role="status">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <p className="min-w-0 flex-1 font-bold text-amber-900 dark:text-amber-100">{t('Approve in your Anbarr Pay app with your PIN')}</p>
          <button
            type="button"
            onClick={() => void cancel()}
            disabled={busy}
            className="h-8 shrink-0 rounded border border-slate-300 px-2 text-xs font-bold disabled:opacity-50 dark:border-slate-700"
          >
            {t('Cancel')}
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-sm">
            <span className="mb-1 block font-bold">{t('Phone number or email your Anbarr Pay wallet uses')}</span>
            <input
              value={account}
              onChange={(event) => setAccount(event.target.value)}
              maxLength={120}
              inputMode="email"
              autoComplete="email"
              className={fieldClass}
            />
          </label>
          <button
            type="button"
            onClick={() => void connect()}
            disabled={busy}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded bg-[#0B3B60] font-bold text-white disabled:opacity-50 dark:bg-[#00875A]"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Wallet className="h-4 w-4" aria-hidden="true" />}
            {t('Send to my Anbarr Pay app')}
          </button>
          <p className="text-[#5B6773] dark:text-slate-400">
            {t('No account yet? Open one at anbarrpay.com, then come back here.')}
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-1.5 font-bold text-rose-700 dark:text-rose-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </section>
  );
};

/** One line on the application forms, so nobody is surprised at the approval step. */
export const AnbarrAccountNote: React.FC = () => (
  <p className="flex items-start gap-2 rounded border border-[#DCE1E5] p-2.5 text-[11px] text-[#2f4254] dark:border-[#1E2E3D] dark:text-slate-300">
    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00875A]" aria-hidden="true" />
    {t('Every seller on ABU needs an Anbarr Pay account. Your earnings are paid into it, and ABU approves your store or product once it is linked.')}
  </p>
);
