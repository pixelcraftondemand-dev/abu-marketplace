import React, { useEffect } from 'react';
import { ArrowRight } from 'lucide-react';
import { AbuLogo } from './AbuLogo';
import { LanguagePicker } from './LanguagePicker';
import { countryLabel, t } from '../lib/i18n';
import { countryInfo, type CountryCode } from '../lib/westAfrica';

/**
 * Shown once to a visitor from a country ABU has not launched in yet (its switch in
 * westAfrica.ts is off). It says ABU is coming, then lets them browse the Sierra Leone
 * shop, which is where they stay until their own country launches.
 */
export const ComingSoonPage: React.FC<{
  country: CountryCode;
  /** Closes the page and leaves the visitor in the Sierra Leone shop. */
  onBrowse: () => void;
}> = ({ country, onBrowse }) => {
  // Escape closes the page like the button. Caught first, so it does not also close the
  // experience chooser waiting underneath.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      onBrowse();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onBrowse]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="coming-soon-title"
      className="fixed inset-0 z-[80] overflow-y-auto bg-gradient-to-b from-[#002541] to-[#0B3B60] text-white"
    >
      <div className="mx-auto flex min-h-full w-full max-w-xl flex-col px-4 py-4 sm:px-6 sm:py-6">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AbuLogo size={36} />
            <span className="text-lg font-black tracking-tight">ABU</span>
          </span>
          <LanguagePicker />
        </div>

        <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#7fa6d0]/30 bg-white/10 px-3 py-1 text-xs font-bold text-[#8df7c1]">
            <span aria-hidden="true">{countryInfo(country).flag}</span>
            {countryLabel(country)}
          </span>
          <h1 id="coming-soon-title" className="mt-4 text-2xl font-extrabold leading-tight sm:text-3xl">
            {t('ABU is coming to your country soon')}
          </h1>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[#d0e4ff]">
            {t('We are starting in Sierra Leone, then the rest of West Africa.')}
          </p>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-[#d0e4ff]/80">
            {t('Until then, you can browse the Sierra Leone shop. Its prices are in leones and its orders are delivered in Sierra Leone.')}
          </p>
          <button
            type="button"
            autoFocus
            onClick={onBrowse}
            className="mt-6 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#00875A] px-5 text-sm font-bold text-white shadow-md transition-colors hover:bg-[#00704A] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8df7c1] cursor-pointer sm:w-auto"
          >
            {t('Browse the Sierra Leone shop')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
