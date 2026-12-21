import React, { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { t } from '../lib/i18n';

/** Copies text, with an old-browser fallback for phones that block the clipboard API. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea way
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  } catch {
    return false;
  }
}

/**
 * A tracking number that copies itself the moment it is tapped, then says "Copied".
 * Used wherever a buyer sees their tracking number, so it can be pasted into the tracker
 * or sent on WhatsApp without retyping it.
 */
export const CopyCode: React.FC<{ code: string; className?: string; label?: string }> = ({
  code,
  className = '',
  label,
}) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      onClick={async (event) => {
        event.stopPropagation();
        if (await copyText(code)) setCopied(true);
      }}
      aria-label={t('Copy tracking number {code}', { code })}
      title={t('Tap to copy')}
      className={`inline-flex items-center gap-1.5 font-mono slashed-zero font-bold tracking-wider cursor-pointer transition-colors ${className}`}
    >
      {label && <span className="font-sans tracking-normal font-semibold">{label}</span>}
      <span>{code}</span>
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
      )}
      <span className="sr-only" aria-live="polite">{copied ? t('Copied') : ''}</span>
      {copied && <span className="font-sans text-[11px] tracking-normal" aria-hidden="true">{t('Copied')}</span>}
    </button>
  );
};
