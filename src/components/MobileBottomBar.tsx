import React, { useEffect, useState } from 'react';
import {
  ShoppingBag,
  LayoutGrid,
  LandPlot,
  Wrench,
  Building2,
  ShoppingCart,
  User,
  Heart,
  PackageSearch,
  X,
  ChevronRight,
} from 'lucide-react';
import { Category, UserProfile, ViewMode, VisitorIntent } from '../types';
import { t } from '../lib/i18n';
import { InstallAppButton } from './InstallAppButton';
import { IntentSwitcher } from './IntentChooser';

interface MobileBottomBarProps {
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
  selectedCategory: Category;
  onSelectCategory: (cat: Category) => void;
  cartCount: number;
  onOpenCart: () => void;
  currentUser?: UserProfile | null;
  onOpenWhatsAppAuth?: (mode?: 'signin' | 'signup') => void;
  onOpenWishlist?: () => void;
  onOpenOrderTracking?: () => void;
  wishlistCount?: number;
  intent?: VisitorIntent | null;
  onSelectIntent?: (intent: VisitorIntent) => void;
}

type Panel = 'browse' | 'account' | null;

/**
 * Five tabs on phones: Shop, Categories, Services, Cart and Account. Property and Stores sit
 * in the Categories panel; saved items, the app and the experience switch (language and light or dark are in the header menu)
 * sit in the Account panel, so the header can stay small.
 */
export const MobileBottomBar: React.FC<MobileBottomBarProps> = ({
  activeView,
  onSelectView,
  selectedCategory,
  onSelectCategory,
  cartCount,
  onOpenCart,
  currentUser,
  onOpenWhatsAppAuth,
  onOpenWishlist,
  onOpenOrderTracking,
  wishlistCount = 0,
  intent,
  onSelectIntent,
}) => {
  const [panel, setPanel] = useState<Panel>(null);

  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel]);

  const go = (view: ViewMode) => {
    setPanel(null);
    onSelectView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const shopActive = activeView === 'marketplace' && selectedCategory === 'All' && panel === null;
  const browseActive =
    panel === 'browse' ||
    (panel === null && (activeView === 'stores' || activeView === 'property' || (activeView === 'marketplace' && selectedCategory !== 'All')));
  const servicesActive = activeView === 'services' && panel === null;

  const tab = (active: boolean) =>
    `flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors cursor-pointer ${
      active
        ? 'text-[#00875A] dark:text-[#8df7c1]'
        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
    }`;
  const label = 'text-[11px] font-bold leading-none truncate max-w-full px-0.5';
  const row =
    'flex w-full min-h-[52px] items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-[#0E2A42] cursor-pointer';

  return (
    <>
      {panel && (
        <div className="md:hidden fixed inset-0 z-[45]" role="presentation">
          <button
            type="button"
            aria-label={t('Close')}
            onClick={() => setPanel(null)}
            className="absolute inset-0 bg-[#001526]/60 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={panel === 'browse' ? t('Browse') : t('Account')}
            className="absolute inset-x-0 bottom-0 max-h-[80svh] overflow-y-auto rounded-t-3xl bg-white px-3 pt-3 dark:bg-[#071C2E] shadow-2xl animate-in slide-in-from-bottom-4 duration-200 motion-reduce:animate-none"
            style={{ paddingBottom: 'calc(84px + env(safe-area-inset-bottom, 0px))' }}
          >
            <div className="flex items-center justify-between px-2 pb-2">
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {panel === 'browse' ? t('Browse') : currentUser ? t('Hi, {name}', { name: currentUser.name.split(' ')[0] }) : t('Account')}
              </h2>
              <button
                type="button"
                onClick={() => setPanel(null)}
                aria-label={t('Close')}
                className="h-11 w-11 -mr-2 flex items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#0E2A42] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {panel === 'browse' ? (
              <div className="space-y-1">
                <button
                  type="button"
                  className={row}
                  onClick={() => {
                    setPanel(null);
                    onSelectView('marketplace');
                    requestAnimationFrame(() =>
                      document.getElementById('category-scroll-container')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                    );
                  }}
                >
                  <LayoutGrid className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                  <span className="flex-1">{t('Shop by Category')}</span>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </button>
                <button type="button" className={row} onClick={() => go('property')}>
                  <LandPlot className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                  <span className="flex-1">{t('Property, land and vehicles')}</span>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </button>
                <button type="button" className={row} onClick={() => go('stores')} aria-label={t('Stores and Showrooms')}>
                  <Building2 className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                  <span className="flex-1">{t('Stores')}</span>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                <button
                  type="button"
                  className={row}
                  onClick={() => {
                    setPanel(null);
                    onOpenWhatsAppAuth?.(currentUser ? undefined : 'signin');
                  }}
                >
                  {currentUser ? (
                    <img src={currentUser.avatar} alt="" className="h-6 w-6 rounded-full object-cover border border-[#00875A]" />
                  ) : (
                    <User className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                  )}
                  <span className="flex-1">{currentUser ? t('Your account') : t('Sign in or create an account')}</span>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </button>
                {onOpenOrderTracking && (
                  <button
                    type="button"
                    className={row}
                    onClick={() => {
                      setPanel(null);
                      onOpenOrderTracking();
                    }}
                  >
                    <PackageSearch className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                    <span className="flex-1">{t('Track an order')}</span>
                    <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  </button>
                )}
                {onOpenWishlist && (
                  <button
                    type="button"
                    className={row}
                    onClick={() => {
                      setPanel(null);
                      onOpenWishlist();
                    }}
                  >
                    <Heart className="h-5 w-5 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
                    <span className="flex-1">{t('Saved items')}</span>
                    {wishlistCount > 0 && (
                      <span className="min-w-6 h-6 px-1.5 rounded-full bg-[#D84315] text-white text-xs font-extrabold flex items-center justify-center">
                        {wishlistCount}
                      </span>
                    )}
                  </button>
                )}

                {intent && onSelectIntent && (
                  <div className="pt-2">
                    <p className="px-3 pb-1 text-xs font-bold text-slate-500 dark:text-slate-400">{t('I am here to')}</p>
                    <div className="-mx-3">
                      <IntentSwitcher
                        intent={intent}
                        onSelect={(next) => {
                          setPanel(null);
                          onSelectIntent(next);
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 px-3 pt-4">
                  <InstallAppButton />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <nav
        aria-label={t('Mobile Navigation')}
        data-bottom-bar=""
        className={`md:hidden fixed bottom-0 left-0 right-0 ${panel ? 'z-[46]' : 'z-40'} bg-white/95 dark:bg-[#0A1E2E]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#1B3347] shadow-[0_-4px_16px_rgb(var(--shadow-tint)/0.08)] dark:shadow-[0_-4px_20px_rgb(var(--shadow-tint)/0.3)] transition-colors duration-200`}
        style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom, 0.375rem))' }}
      >
        <div className="grid grid-cols-5 h-[60px] items-center max-w-md mx-auto">
          <button
            type="button"
            onClick={() => {
              setPanel(null);
              onSelectView('marketplace');
              if (selectedCategory !== 'All') onSelectCategory('All');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={tab(shopActive)}
            aria-current={shopActive ? 'page' : undefined}
            aria-label={t('Shop Catalog')}
          >
            <ShoppingBag className="w-[22px] h-[22px]" strokeWidth={shopActive ? 2.5 : 2} aria-hidden="true" />
            <span className={label}>{t('Shop')}</span>
          </button>

          <button
            type="button"
            onClick={() => setPanel(panel === 'browse' ? null : 'browse')}
            className={tab(browseActive)}
            aria-expanded={panel === 'browse'}
            aria-label={t('Browse Categories')}
          >
            <LayoutGrid className="w-[22px] h-[22px]" strokeWidth={browseActive ? 2.5 : 2} aria-hidden="true" />
            <span className={label}>{t('Categories')}</span>
          </button>

          <button
            type="button"
            onClick={() => go('services')}
            className={tab(servicesActive)}
            aria-current={servicesActive ? 'page' : undefined}
            aria-label={t('Certified Artisans')}
          >
            <Wrench className="w-[22px] h-[22px]" strokeWidth={servicesActive ? 2.5 : 2} aria-hidden="true" />
            <span className={label}>{t('Services')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPanel(null);
              onOpenCart();
            }}
            className={tab(false)}
            aria-label={cartCount > 0 ? t('Shopping Cart, {count} items', { count: cartCount }) : t('Shopping Cart')}
          >
            <span className="relative">
              <ShoppingCart className="w-[22px] h-[22px]" strokeWidth={2} aria-hidden="true" />
              {cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#00875A] text-white text-[10px] font-extrabold flex items-center justify-center ring-2 ring-white dark:ring-[#0A1E2E]">
                  {cartCount > 99 ? '99+' : cartCount}
                </span>
              )}
            </span>
            <span className={label}>{t('Cart')}</span>
          </button>

          <button
            type="button"
            onClick={() => setPanel(panel === 'account' ? null : 'account')}
            className={tab(panel === 'account')}
            aria-expanded={panel === 'account'}
            aria-label={currentUser ? t('User Profile') : t('Account')}
          >
            {currentUser ? (
              <span className="relative">
                <img src={currentUser.avatar} alt="" className="w-[22px] h-[22px] rounded-full object-cover border border-[#00875A]" />
                <span className="w-2 h-2 rounded-full bg-[#16A34A] absolute -bottom-0.5 -right-0.5 ring-1 ring-white dark:ring-[#0A1E2E]" />
              </span>
            ) : (
              <User className="w-[22px] h-[22px]" strokeWidth={panel === 'account' ? 2.5 : 2} aria-hidden="true" />
            )}
            <span className={label}>{t('Account')}</span>
          </button>
        </div>
      </nav>
    </>
  );
};
