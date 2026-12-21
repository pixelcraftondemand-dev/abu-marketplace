import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Building2,
  Heart,
  Languages,
  Menu,
  Monitor,
  Moon,
  PackageSearch,
  ShieldCheck,
  Store,
  Sun,
  X,
} from 'lucide-react';
import { LANGUAGES, t } from '../lib/i18n';
import { useMarket } from '../lib/market';
import type { ThemePreference } from '../lib/theme';
import { InstallAppButton } from './InstallAppButton';

interface HeaderMenuProps {
  onOpenStores: () => void;
  onOpenWishlist: () => void;
  wishlistCount: number;
  onOpenOrderTracking?: () => void;
  onOpenMerchantHub?: () => void;
  isShopApproved?: boolean;
  onOpenAdmin?: () => void;
  themePreference?: ThemePreference;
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
  onOpenMerchantHub,
  isShopApproved = false,
  onOpenAdmin,
  themePreference = 'system',
  onChangeTheme,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const { language, setLanguage } = useMarket();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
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
        aria-label={open ? t('Close menu') : t('Menu')}
        className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-xl sm:rounded-full text-[#cce6fe] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
      >
        {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
      </button>

      {open && (
        <div
          id={panelId}
          className="absolute right-0 top-full z-50 mt-2 w-[min(19rem,calc(100vw-1rem))] origin-top-right rounded-2xl border border-[#DCE1E5] bg-white p-2 text-[#12202C] shadow-[0_18px_40px_-12px_rgba(0,21,38,0.45)] dark:border-[#1E2E3D] dark:bg-[#0E1C29] dark:text-slate-100 animate-in fade-in zoom-in-95 duration-150 motion-reduce:animate-none"
        >
          <nav aria-label={t('Menu')}>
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
            {onOpenOrderTracking && (
              <button type="button" className={row} onClick={go(onOpenOrderTracking)}>
                <PackageSearch className={icon} aria-hidden="true" />
                {t('Track an order')}
              </button>
            )}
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

          <div className="my-2 border-t border-[#E5E9ED] dark:border-[#1E2E3D]" />

          <p className="px-3 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wider text-[#5B6874] dark:text-slate-400">
            {t('Settings')}
          </p>

          {setLanguage && (
            <label className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold">
              <Languages className={icon} aria-hidden="true" />
              <span className="flex-1">{t('Language')}</span>
              <select
                value={language}
                onChange={(event) => setLanguage(event.target.value as typeof language)}
                className="h-9 rounded-lg border border-[#DCE1E5] bg-[#F7F9FA] px-2 text-sm font-semibold text-[#12202C] dark:border-[#2A3E50] dark:bg-[#132536] dark:text-slate-100 cursor-pointer"
              >
                {LANGUAGES.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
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
                      className={`flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-xs font-bold transition-colors cursor-pointer ${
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

          <InstallAppButton className="mx-3 mb-1 mt-2 w-[calc(100%-1.5rem)] max-sm:hidden" />
        </div>
      )}
    </div>
  );
};
