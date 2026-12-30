import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AbuLogo } from './AbuLogo';
import {
  Building2,
  CalendarCheck,
  Heart,
  Coins,
  Languages,
  LocateFixed,
  Loader2,
  Menu,
  Monitor,
  Moon,
  PackageSearch,
  ShieldCheck,
  Store,
  Sun,
  X,
} from 'lucide-react';
import { LANGUAGES, MACHINE_TRANSLATED, automaticLanguage, countryLabel, currencyLabel, t } from '../lib/i18n';
import { CURRENCIES, countryInfo, type CurrencyCode, type LanguageCode } from '../lib/westAfrica';
import { useMarket } from '../lib/market';
import type { ThemePreference } from '../lib/theme';
import { InstallAppButton } from './InstallAppButton';
import { IntentSwitcher } from './IntentChooser';
import type { VisitorIntent } from '../types';

interface HeaderMenuProps {
  onOpenStores: () => void;
  onOpenWishlist: () => void;
  wishlistCount: number;
  onOpenOrderTracking?: () => void;
  /** What this person booked, and the jobs they were booked for. */
  onOpenBookings?: () => void;
  onOpenMerchantHub?: () => void;
  isShopApproved?: boolean;
  onOpenAdmin?: () => void;
  themePreference?: ThemePreference;
  /** Buying, Services or Selling: on phones the switch lives here. */
  intent?: VisitorIntent | null;
  onSelectIntent?: (intent: VisitorIntent) => void;
  onChangeTheme?: (next: ThemePreference) => void;
}

const THEMES: Array<{ value: ThemePreference; label: () => string; Icon: typeof Sun }> = [
  { value: 'system', label: () => t('Automatic'), Icon: Monitor },
  { value: 'light', label: () => t('Light'), Icon: Sun },
  { value: 'dark', label: () => t('Dark'), Icon: Moon },
];

/**
 * The one menu button at the end of the header. Everything the shop needs now and then
 * (stores, saved items, tracking, selling, language, light or dark) lives here, so the
 * bar itself keeps only search, cart, notifications and the account.
 */
export const HeaderMenu: React.FC<HeaderMenuProps> = ({
  onOpenStores,
  onOpenWishlist,
  wishlistCount,
  onOpenOrderTracking,
  onOpenBookings,
  onOpenMerchantHub,
  isShopApproved = false,
  onOpenAdmin,
  themePreference = 'system',
  onChangeTheme,
  intent,
  onSelectIntent,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const panelId = useId();
  const { language, setLanguage, languageChoice, currency, currencyChoice, setCurrency, locatedCountry, locateMe } = useMarket();
  const [locating, setLocating] = useState(false);
  const [locateNote, setLocateNote] = useState('');
  const useMyLocation = async () => {
    if (!locateMe || locating) return;
    setLocating(true);
    setLocateNote('');
    const country = await locateMe().catch(() => null);
    setLocating(false);
    setLocateNote(
      country
        ? t('Set for {country}: {language} and {currency}.', {
            country: countryLabel(country),
            language: languageName(automaticLanguage(countryInfo(country).language)),
            currency: countryInfo(country).currency,
          })
        : t('Location is off or outside West Africa. Choose below instead.'),
    );
  };
  const languageName = (code: LanguageCode) => LANGUAGES.find((entry) => entry.code === code)?.name ?? code;

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!wrapRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    // The page behind stays put while the menu is open, and the first link takes focus.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.querySelector<HTMLElement>('nav button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  /** A link in the menu does its job and closes the menu. */
  const go = (action?: () => void) => () => {
    setOpen(false);
    action?.();
  };

  const row =
    'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[#12202C] hover:bg-[#F1F5F8] focus-visible:bg-[#F1F5F8] dark:text-slate-100 dark:hover:bg-white/5 dark:focus-visible:bg-white/5 cursor-pointer';
  const icon = 'h-[18px] w-[18px] shrink-0 text-[#00875A] dark:text-[#8df7c1]';

  return (
    <div ref={wrapRef} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t('Menu')}
        className="-ml-1 flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-xl sm:rounded-full text-[#cce6fe] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
      >
        <Menu className="h-5 w-5" aria-hidden="true" />
      </button>

      {open && createPortal(
        <>
        {/* Dim the shop behind; a tap there closes the menu. */}
        <div
          aria-hidden="true"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-[60] bg-[#001526]/55 backdrop-blur-[2px] animate-in fade-in duration-200 motion-reduce:animate-none"
        />
        <aside
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-modal="true"
          aria-label={t('Menu')}
          className="fixed inset-y-0 start-0 z-[61] flex w-[min(20rem,86vw)] flex-col overflow-y-auto bg-white text-[#12202C] shadow-[12px_0_40px_-12px_rgba(0,21,38,0.5)] dark:bg-[#0E1C29] dark:text-slate-100 animate-in slide-in-from-left rtl:slide-in-from-right duration-200 motion-reduce:animate-none"
          style={{ paddingTop: 'var(--app-top, 0px)', paddingBottom: 'var(--app-bottom, 0px)' }}
        >
          <div className="flex items-center justify-between bg-[#002541] px-4 py-3 text-white">
            <span className="flex items-center gap-2">
              <AbuLogo size={28} />
              <span className="flex flex-col leading-none">
                <span className="text-base font-black">ABU</span>
                <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-[#8df7c1]">{t('Marketplace')}</span>
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
              }}
              aria-label={t('Close menu')}
              className="flex h-10 w-10 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <div className="p-2">
          <nav aria-label={t('Menu')}>
            {onOpenOrderTracking && (
              <button type="button" className={row} onClick={go(onOpenOrderTracking)}>
                <PackageSearch className={icon} aria-hidden="true" />
                {t('Track an order')}
              </button>
            )}
            {onOpenBookings && (
              <button type="button" className={row} onClick={go(onOpenBookings)}>
                <CalendarCheck className={icon} aria-hidden="true" />
                {t('Bookings')}
              </button>
            )}
            <button type="button" className={row} onClick={go(onOpenStores)}>
              <Building2 className={icon} aria-hidden="true" />
              {t('Stores')}
            </button>
            <button type="button" className={row} onClick={go(onOpenWishlist)}>
              <Heart className={icon} aria-hidden="true" />
              <span className="flex-1">{t('Saved items')}</span>
              {wishlistCount > 0 && (
                <span className="min-w-6 rounded-full bg-[#D84315] px-1.5 py-0.5 text-center text-xs font-extrabold text-white">
                  {wishlistCount}
                </span>
              )}
            </button>
            {onOpenMerchantHub && (
              <button type="button" className={row} onClick={go(onOpenMerchantHub)}>
                <Store className={icon} aria-hidden="true" />
                {isShopApproved ? t('My store') : t('Sell on ABU')}
              </button>
            )}
            {onOpenAdmin && (
              <button type="button" className={row} onClick={go(onOpenAdmin)}>
                <ShieldCheck className="h-[18px] w-[18px] shrink-0 text-amber-500" aria-hidden="true" />
                {t('Admin')}
              </button>
            )}
          </nav>

          {intent && onSelectIntent && (
            <div className="sm:hidden">
              <p className="px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-[#5B6874] dark:text-slate-400">
                {t('I am here for')}
              </p>
              <div className="-mx-1">
                <IntentSwitcher
                  intent={intent}
                  onSelect={(next) => {
                    setOpen(false);
                    onSelectIntent(next);
                  }}
                />
              </div>
            </div>
          )}

          <div className="my-2 border-t border-[#E5E9ED] dark:border-[#1E2E3D]" />

          <p className="px-3 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wider text-[#5B6874] dark:text-slate-400">
            {t('Settings')}
          </p>

          {locateMe && (
            <div className="px-3 pb-1">
              <button
                type="button"
                onClick={useMyLocation}
                disabled={locating}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00875A] px-3 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#007049] disabled:opacity-70 cursor-pointer"
              >
                {locating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LocateFixed className="h-4 w-4" aria-hidden="true" />}
                {locatedCountry ? t('Update from my location') : t('Use my location')}
              </button>
              <p className="mt-1.5 text-[11px] leading-snug text-[#5B6874] dark:text-slate-400" role="status">
                {locateNote ||
                  (locatedCountry
                    ? t('Language and currency follow {country}.', { country: countryLabel(locatedCountry) })
                    : t('Sets your language and currency for you.'))}
              </p>
            </div>
          )}

          {setLanguage && (
            <label className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold">
              <Languages className={icon} aria-hidden="true" />
              <span className="flex-1">{t('Language')}</span>
              <select
                value={languageChoice ?? ''}
                onChange={(event) => setLanguage((event.target.value || null) as LanguageCode | null)}
                className="h-9 max-w-[9.5rem] rounded-lg border border-[#DCE1E5] bg-[#F7F9FA] px-2 text-sm font-semibold text-[#12202C] dark:border-[#2A3E50] dark:bg-[#132536] dark:text-slate-100 cursor-pointer"
              >
                <option value="">{t('Automatic')} · {languageName(language)}</option>
                {LANGUAGES.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {MACHINE_TRANSLATED.has(language) && (
            <p className="px-3 pb-1 text-[11px] leading-snug text-[#5B6874] dark:text-slate-400">
              {t('This language is new. Some words may read oddly; English shows where a word is missing.')}
            </p>
          )}

          {setCurrency && (
            <label className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold">
              <Coins className={icon} aria-hidden="true" />
              <span className="flex-1">{t('Currency')}</span>
              <select
                value={currencyChoice ?? ''}
                onChange={(event) => setCurrency((event.target.value || null) as CurrencyCode | null)}
                className="h-9 max-w-[9.5rem] rounded-lg border border-[#DCE1E5] bg-[#F7F9FA] px-2 text-sm font-semibold text-[#12202C] dark:border-[#2A3E50] dark:bg-[#132536] dark:text-slate-100 cursor-pointer"
              >
                <option value="">{t('Automatic')} · {currency}</option>
                {(Object.keys(CURRENCIES) as CurrencyCode[]).map((code) => (
                  <option key={code} value={code}>
                    {code} · {currencyLabel(code)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {setCurrency && (
            <p className="px-3 pb-1 text-[11px] leading-snug text-[#5B6874] dark:text-slate-400">
              {t('Prices show in the seller’s currency, with an estimate in yours.')}
            </p>
          )}

          {onChangeTheme && (
            <div className="px-3 py-2">
              <p id={`${panelId}-theme`} className="mb-2 text-sm font-semibold">
                {t('Appearance')}
              </p>
              <div
                role="radiogroup"
                aria-labelledby={`${panelId}-theme`}
                className="grid grid-cols-3 gap-1 rounded-xl bg-[#F1F5F8] p-1 dark:bg-[#132536]"
              >
                {THEMES.map(({ value, label, Icon }) => {
                  const selected = themePreference === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onChangeTheme(value)}
                      className={`flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-xs font-bold leading-tight transition-colors cursor-pointer [overflow-wrap:anywhere] ${
                        selected
                          ? 'bg-white text-[#0B3B60] shadow-sm dark:bg-[#00875A] dark:text-white'
                          : 'text-[#5B6874] hover:text-[#12202C] dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {label()}
                    </button>
                  );
                })}
              </div>
              {themePreference === 'system' && (
                <p className="mt-1.5 text-[11px] text-[#5B6874] dark:text-slate-400">
                  {t('Follows your phone or computer.')}
                </p>
              )}
            </div>
          )}

          <InstallAppButton className="mx-3 mb-1 mt-2 w-[calc(100%-1.5rem)]" />
          </div>
        </aside>
        </>,
        document.body,
      )}
    </div>
  );
};
