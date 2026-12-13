import React, { useEffect, useState } from 'react';
import { Check, Link2 } from 'lucide-react';
import { whatsappShareUrl } from '../lib/share';
import { i18nKey, t } from '../lib/i18n';

/** WhatsApp's own mark, so sellers recognise the button at a glance. */
export const WhatsAppMark: React.FC<{ className?: string }> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg className={`${className} shrink-0 fill-current`} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
  </svg>
);

interface ShareOnWhatsAppProps {
  /** The public page being shared. */
  link: string;
  /** The ready message, ending with the link, that WhatsApp opens with. */
  message: string;
  label?: string;
  /** Also offer a plain "Copy link" for Facebook, SMS or a shop sign. */
  withCopy?: boolean;
  /** "sm" for the inbox, "md" for the store dashboard. */
  size?: 'sm' | 'md';
}

/**
 * Opens WhatsApp with the seller's message ready, so they only choose who to send it to.
 * A plain link, not script, so it also works where pop-ups are blocked.
 */
export const ShareOnWhatsApp: React.FC<ShareOnWhatsAppProps> = ({
  link,
  message,
  label = i18nKey('Share on WhatsApp'),
  withCopy = true,
  size = 'sm',
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Clipboard can be blocked; the link stays visible in the WhatsApp message instead.
      window.prompt(t('Copy this link'), link);
    }
  };

  const height = size === 'sm' ? 'h-7 px-2 text-[10px]' : 'h-8 px-2.5 text-[11px]';

  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <a
        href={whatsappShareUrl(message)}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center gap-1 rounded bg-[#1DA851] font-bold text-white hover:bg-[#168a42] ${height}`}
      >
        <WhatsAppMark className={size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
        {t(label)}
      </a>
      {withCopy && (
        <button
          type="button"
          onClick={() => void copy()}
          className={`inline-flex items-center gap-1 rounded border border-[#DCE1E5] font-bold text-[#0B3B60] hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800 ${height}`}
        >
          {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Link2 className="h-3 w-3" aria-hidden="true" />}
          {copied ? t('Copied') : t('Copy link')}
        </button>
      )}
    </div>
  );
};
