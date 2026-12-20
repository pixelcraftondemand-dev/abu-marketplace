import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { i18nKey, t } from '../lib/i18n';
import {
  BLOCKER_TEXT,
  DELETION_KEEPS,
  DELETION_REMOVES,
  blockerTitle,
  type DeletionBlocker,
} from '../lib/accountDeletion';

interface DeleteAccountFlowProps {
  /** Shown so the shopper knows which account goes. */
  accountLabel: string;
  /** Back to the account screen; nothing has changed. */
  onBack: () => void;
  /** The account is gone: sign this device out. */
  onDeleted: () => void;
}

type Step = 'checking' | 'blocked' | 'explain';

const BulletList: React.FC<{ title: string; items: string[] }> = ({ title, items }) => (
  <div className="space-y-1.5">
    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
    <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-600 marker:text-slate-400 dark:text-slate-300">
      {items.map((item) => (
        <li key={item}>{t(item)}</li>
      ))}
    </ul>
  </div>
);

/**
 * "Delete account" in the account window, so it works on the website and inside the phone app.
 * It checks first and says what to finish (an order on its way, a live store), then says what
 * goes and what the stores keep, and deletes only after the shopper ticks that they understand.
 */
export const DeleteAccountFlow: React.FC<DeleteAccountFlowProps> = ({ accountLabel, onBack, onDeleted }) => {
  const [step, setStep] = useState<Step>('checking');
  const [blockers, setBlockers] = useState<DeletionBlocker[]>([]);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    setStep('checking');
    setError(null);
    try {
      const found = await api.deletionBlockers();
      setBlockers(found);
      setStep(found.length > 0 ? 'blocked' : 'explain');
    } catch {
      setError(i18nKey('We could not check your account. Please try again.'));
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.deleteAccount();
      if (result.deleted) {
        onDeleted();
        return;
      }
      // An order may have been placed since the first check.
      setBlockers(result.blockers);
      setStep('blocked');
    } catch {
      setError(i18nKey('We could not delete your account. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="delete-account-title" className="space-y-4 text-left">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          disabled={busy}
          aria-label={t('Back')}
          className="-ml-1.5 rounded-full p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-white/10"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h2 id="delete-account-title" className="text-lg font-black text-slate-900 dark:text-white">
          {step === 'blocked' ? t('Finish these first') : t('Delete your account?')}
        </h2>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
          {t(error)}
        </p>
      )}

      {step === 'checking' &&
        (error ? (
          <button
            type="button"
            onClick={() => void check()}
            className="w-full rounded-xl border-2 border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50 dark:border-white/15 dark:text-white dark:hover:bg-white/10"
          >
            {t('Try again')}
          </button>
        ) : (
          <p role="status" className="py-6 text-center text-sm text-slate-600 dark:text-slate-300">
            {t('Checking your orders…')}
          </p>
        ))}

      {step === 'blocked' && (
        <>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t('Your account cannot be deleted yet. Nothing has changed.')}
          </p>
          <ul className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-white/10 dark:border-white/10">
            {blockers.map((blocker) => (
              <li key={blocker.code} data-blocker={blocker.code} className="space-y-1 py-3">
                <p className="text-sm font-bold text-slate-900 dark:text-white">{t(blockerTitle(blocker), { count: blocker.count })}</p>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t(BLOCKER_TEXT[blocker.code].fix)}</p>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onBack}
            className="w-full rounded-xl bg-[#00875A] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#006f4a]"
          >
            {t('OK')}
          </button>
        </>
      )}

      {step === 'explain' && (
        <>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t('This deletes {account} for good. It cannot be undone.', { account: accountLabel })}
          </p>
          <BulletList title={t('What is deleted')} items={DELETION_REMOVES} />
          <BulletList title={t('What the stores keep')} items={DELETION_KEEPS} />
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border-2 border-slate-200 p-3 text-sm font-semibold text-slate-800 dark:border-white/15 dark:text-white">
            <input
              type="checkbox"
              checked={understood}
              onChange={(event) => setUnderstood(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-rose-700"
            />
            <span>{t('I understand that my account will be deleted and cannot be brought back')}</span>
          </label>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={!understood || busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              <span>{busy ? t('Deleting your account…') : t('Delete my account')}</span>
            </button>
            <button
              type="button"
              onClick={onBack}
              disabled={busy}
              className="py-2 text-xs font-bold text-slate-700 hover:text-slate-900 disabled:opacity-40 dark:text-slate-300 dark:hover:text-white"
            >
              {t('Keep my account')}
            </button>
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            <a href="/delete-account" className="font-bold text-[#00704A] underline underline-offset-2 dark:text-[#8df7c1]">
              {t('More about deleting your account')}
            </a>
          </p>
        </>
      )}
    </section>
  );
};
