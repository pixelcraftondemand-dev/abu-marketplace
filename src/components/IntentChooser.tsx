import React from 'react';
import { ShoppingBag, Wrench, Store, Check, type LucideIcon } from 'lucide-react';
import type { VisitorIntent } from '../types';
import { i18nKey, t } from '../lib/i18n';

interface IntentOption {
  id: VisitorIntent;
  label: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

export const INTENT_OPTIONS: IntentOption[] = [
  {
    id: 'buyer',
    label: i18nKey('Buying'),
    title: i18nKey('Shop products'),
    description: i18nKey('Browse verified sellers, compare prices, save favourites and track deliveries.'),
    icon: ShoppingBag,
  },
  {
    id: 'service',
    label: i18nKey('Services'),
    title: i18nKey('Hire services'),
    description: i18nKey('Find certified artisans and technicians, compare rates and book a visit.'),
    icon: Wrench,
  },
  {
    id: 'seller',
    label: i18nKey('Selling'),
    title: i18nKey('Sell on ABU'),
    description: i18nKey('Open a store, list products or offer a service to shoppers across Sierra Leone.'),
    icon: Store,
  },
];

/** Compact switcher shown in the page once a visitor has chosen an experience. */
export const IntentSwitcher: React.FC<{
  intent: VisitorIntent;
  onSelect: (intent: VisitorIntent) => void;
}> = ({ intent, onSelect }) => (
  <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 pt-2">
    <div
      role="group"
      aria-label={t('Marketplace experience')}
      className="@container flex items-center gap-1 rounded-2xl border border-[#E3E9EF] bg-white p-1.5 shadow-[var(--shadow-card)] dark:border-[#1C2C3A] dark:bg-[#0F1B26]"
    >
      <span className="hidden pl-1.5 pr-2 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#5C6B79] dark:text-slate-400 sm:inline">
        {t('Experience')}
      </span>
      <span className="mx-0.5 hidden h-4 w-px bg-[#E3E9EF] dark:bg-[#1C2C3A] sm:block" aria-hidden="true" />
      {INTENT_OPTIONS.map((option) => {
        const Icon = option.icon;
        const isActive = intent === option.id;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onSelect(option.id)}
            aria-pressed={isActive}
            className={`flex min-h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-2 py-1 text-center text-[11px] font-bold leading-tight transition-all cursor-pointer sm:flex-none sm:gap-1.5 sm:px-3 ${
              isActive
                ? 'bg-gradient-to-b from-[#0B3B60] to-[#002541] text-white shadow-sm dark:from-[#00875A] dark:to-[#00704A]'
                : 'text-[#5C6B79] hover:bg-[#F0F4F8] hover:text-[#12202C] dark:text-slate-400 dark:hover:bg-[#1C2C3A] dark:hover:text-white'
            }`}
          >
            {/* In a narrow space (the account menu on a small phone, or large system
                text) the icons give their room to the words, so labels never spill out. */}
            <Icon className="h-3.5 w-3.5 shrink-0 @max-[18rem]:hidden" aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{t(option.label)}</span>
          </button>
        );
      })}
      <span className="ml-auto hidden pr-2 text-[10px] font-medium text-[#8A98A5] dark:text-slate-400 md:inline">
        {t('Switch anytime')}
      </span>
    </div>
  </div>
);

/**
 * First-visit chooser. Picking an experience tailors the marketplace: buyers get the
 * shopfront, service seekers land in the artisan directory, and only the selling
 * experience exposes store/listing tools.
 */
export const IntentChooser: React.FC<{
  isOpen: boolean;
  intent: VisitorIntent | null;
  onChoose: (intent: VisitorIntent) => void;
  /** Close without a decision: the visitor keeps browsing what they opened, as a shopper. */
  onSkip?: () => void;
}> = ({ isOpen, intent, onChoose, onSkip }) => {
  // Escape is the expected way out of any dialog; it means "just let me browse".
  React.useEffect(() => {
    if (!isOpen || !onSkip) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onSkip]);

  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#002541]/60 p-3 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onSkip?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="intent-chooser-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-[#E7ECF0] bg-white p-4 shadow-2xl dark:border-[#1E2E3D] dark:bg-[#111D27] sm:p-6">
        <div className="mb-4 text-center">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#00875A] dark:text-[#8df7c1]">
            {t('Welcome to ABU Marketplace')}
          </span>
          <h2
            id="intent-chooser-title"
            className="mt-1 text-lg font-extrabold tracking-tight text-[#1A242D] dark:text-white sm:text-xl"
          >
            {t('How do you want to use ABU?')}
          </h2>
          <p className="mt-1 text-xs text-[#5B6874] dark:text-slate-400">
            {t('Pick an experience to tailor the marketplace. You can switch at any time.')}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {INTENT_OPTIONS.map((option) => {
            const Icon = option.icon;
            const isCurrent = intent === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onChoose(option.id)}
                className={`group relative flex flex-col items-start gap-2 rounded-lg border p-3.5 text-left transition-all cursor-pointer hover:-translate-y-0.5 hover:shadow-md ${
                  isCurrent
                    ? 'border-[#00875A] bg-[#EEFCF4] dark:border-[#00875A] dark:bg-[#112A1E]'
                    : 'border-[#E7ECF0] bg-white hover:border-[#0B3B60] dark:border-[#1E2E3D] dark:bg-[#0E1720] dark:hover:border-[#38BDF8]'
                }`}
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#0B3B60] text-white dark:bg-[#00875A]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-sm font-extrabold text-[#1A242D] dark:text-white">
                  {t(option.title)}
                </span>
                <span className="text-[11px] leading-relaxed text-[#5B6874] dark:text-slate-400">
                  {t(option.description)}
                </span>
                {isCurrent && (
                  <Check
                    className="absolute right-2.5 top-2.5 h-4 w-4 text-[#00875A] dark:text-[#8df7c1]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="mx-auto mt-3 block rounded-full px-4 py-2 text-xs font-bold text-[#0B3B60] underline-offset-4 transition-colors hover:underline dark:text-[#8df7c1] cursor-pointer"
          >
            {t('Just browsing? Take me to the shop')}
          </button>
        )}
        <p className="mt-1 text-center text-[10px] text-[#5B6874] dark:text-slate-400">
          {t('Selling tools appear only in the Selling experience.')}
        </p>
      </div>
    </div>
  );
};
