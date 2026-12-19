import React from 'react';
import { Languages } from 'lucide-react';
import { LANGUAGES, t } from '../lib/i18n';
import { useMarket } from '../lib/market';

/**
 * English, French or Portuguese. A native select: it is small in the header, works with
 * every phone's own picker and screen reader, and needs no extra code to open.
 */
export const LanguagePicker: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { language, setLanguage } = useMarket();
  if (!setLanguage) return null;
  return (
    <label
      className={`relative flex items-center gap-1 rounded-full border border-[#7ba7cf]/30 bg-[#0B3B60] px-2 py-1.5 text-[11px] font-bold text-[#cce6fe] hover:text-white focus-within:ring-2 focus-within:ring-[#8df7c1] ${className}`}
      title={t('Language')}
    >
      <Languages className="h-3.5 w-3.5 shrink-0 text-[#8df7c1]" aria-hidden="true" />
      {/* The closed control shows just EN, FR or PT; the phone's own list shows the names. */}
      <span aria-hidden="true">{LANGUAGES.find((option) => option.code === language)?.short}</span>
      <select
        value={language}
        onChange={(event) => setLanguage(event.target.value as typeof language)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        aria-label={t('Language')}
      >
        {LANGUAGES.map((option) => (
          <option key={option.code} value={option.code}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
};
