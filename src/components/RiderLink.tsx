import React, { useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { t } from '../lib/i18n';
import { runLink, sendRunLink, type RunKey } from '../lib/riderRuns';
import { actionButton } from './FeedbackForms';

/** Hands a delivery to whoever carries it: the link opens it on their phone, with no account. */
export const RiderLink: React.FC<{ run: RunKey; riderPhone?: string | null }> = ({ run, riderPhone }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(runLink(run));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(t('Copy this link'), runLink(run));
    }
  };

  return (
    <div className="space-y-1.5">
      <p className="text-xs text-slate-700 dark:text-slate-300">{t('Is a rider bringing it? Send them the delivery.')}</p>
      <div className="grid grid-cols-2 gap-2">
        <a href={sendRunLink(run, riderPhone)} target="_blank" rel="noopener noreferrer" className={actionButton('quiet')}>
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          {t('WhatsApp')}
        </a>
        <button type="button" onClick={() => void copy()} className={actionButton('quiet')}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? t('Link copied') : t('Copy link')}
        </button>
      </div>
    </div>
  );
};
