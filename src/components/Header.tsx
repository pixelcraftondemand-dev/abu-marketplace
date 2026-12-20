import React, { useEffect, useState } from 'react';
import { 
  Search, 
  ShoppingCart, 
  Heart, 
  MapPin, 
  ChevronDown, 
  X,
  User,
  Sliders,
  ShieldCheck,
  Loader2,
  Inbox,
  Building2
} from 'lucide-react';
import { LocationNode, Category, UserProfile, ViewMode } from '../types';
import { AbuLogo } from './AbuLogo';
import { ThemeToggle } from './ThemeToggle';
import { LanguagePicker } from './LanguagePicker';
import { InstallAppButton } from './InstallAppButton';
import { NotificationBell } from './NotificationBell';
import { ThemeMode } from '../lib/theme';
import type { AppNotification } from '../services/api';
import { deliveryLabel } from '../lib/market';
import { t } from '../lib/i18n';

interface HeaderProps {
  currentLocation: LocationNode;
  onOpenLocationPicker: () => void;
  onOpenAuth?: (mode?: 'signin' | 'signup') => void;
  cartCount: number;
  wishlistCount: number;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  onOpenOrderTracking: () => void;
  onOpenMerchantHub: (tab?: 'store' | 'single_product' | 'service') => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedCategory: Category;
  onSelectCategory: (cat: Category) => void;
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
  currentUser?: UserProfile | null;
  isShopApproved?: boolean;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  onOpenCMS?: () => void;
  isAdmin?: boolean;
  /** True while Clerk is still initialising, so the sign-up control can show its loading state. */
  isAuthLoading?: boolean;
  /** Unread application and order messages, shown on the inbox button. */
  inboxUnreadCount?: number;
  onOpenInbox?: () => void;
  /** Notification center state; the bell only appears when this is supplied. */
  notifications?: {
    unreadCount: number;
    items: AppNotification[];
    onOpenSale?: () => void;
    onOpenAddProduct?: () => void;
    isLoading: boolean;
    onOpenAll: () => void;
    onMarkAllRead: () => Promise<void>;
    onRead: (id: string) => Promise<void>;
  };
}
export const Header: React.FC<HeaderProps> = ({
  currentLocation,
  onOpenLocationPicker,
  onOpenAuth,
  cartCount,
  wishlistCount,
  onOpenCart,
  onOpenWishlist,
  onOpenMerchantHub,
  searchQuery,
  onSearchChange,
  onSelectCategory,
  activeView,
  onSelectView,
  currentUser,
  isShopApproved = false,
  theme = 'light',
  onToggleTheme,
  onOpenCMS,
  isAdmin,
  isAuthLoading = false,
  inboxUnreadCount = 0,
  onOpenInbox,
  notifications,
}) => {

  // The catalog filters live as the visitor types, so the search button only has
  // to take them to the results rather than looking like a dead control.
  const scrollToResults = () => {
    const target =
      document.getElementById('catalog-results') ?? document.getElementById('main-content');
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // On phones the delivery line folds away once the visitor scrolls, so the header
  // shrinks to the logo, search and cart while they browse.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 120);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className="abu-surface-navy sticky top-0 z-40 bg-gradient-to-r from-[#002541] via-[#032C4A] to-[#002541] text-white shadow-[0_8px_24px_-12px_rgba(0,21,38,0.8)] border-b border-[#144b77]/70 w-full max-w-full overflow-x-clip">
      {/* A whisper of light behind the logo gives the bar depth without adding a
          second competing brand colour. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 left-6 h-32 w-64 rounded-full bg-[#8df7c1]/10 blur-3xl"
      />
      {/* Container with responsive padding */}
      <div className="max-w-[1440px] mx-auto px-2.5 sm:px-6 py-2.5 sm:py-3">
        {/* Main Row: Logo + (Desktop Search) + Action Buttons */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-4 md:gap-6">
          {/* Brand & Monogram Logo + "Create Shop / My Shop" Portal */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 min-w-0">
            <button 
              onClick={() => {
                onSelectView('marketplace');
                onSelectCategory('All');
              }} 
              className="flex items-center gap-1.5 sm:gap-2 text-left shrink-0 group cursor-pointer"
              aria-label={t('ABU Marketplace Home')}
            >
              {/* Single official brand logo to prevent circle duplication on mobile */}
              <AbuLogo size={32} className="shrink-0" />
              <div className="flex flex-col leading-none">
                <span className="font-black tracking-tight text-base sm:text-lg text-white group-hover:text-[#cce6fe] transition-colors leading-none">
                  ABU
                </span>
                <span className="text-[9px] sm:text-[10px] uppercase font-bold text-[#8df7c1] tracking-wider mt-0.5 leading-none">
                  {t('Marketplace')}
                </span>
              </div>
            </button>

            {/* Desktop shortcut to the merchant directory; mobile has it in the bottom bar. */}
            <button
              type="button"
              onClick={() => onSelectView('stores')}
              aria-current={activeView === 'stores' ? 'page' : undefined}
              className={`ml-0.5 hidden md:flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer shrink-0 ${
                activeView === 'stores'
                  ? 'border-[#8df7c1]/60 bg-[#8df7c1]/15 text-white shadow-inner'
                  : 'border-white/10 text-[#cce6fe] hover:border-white/25 hover:bg-white/10 hover:text-white'
              }`}
              title={t('Browse verified merchant storefronts')}
            >
              <Building2 className="w-3.5 h-3.5 text-[#8df7c1]" aria-hidden="true" />
              <span className="hidden lg:inline">{t('Stores')}</span>
            </button>

          </div>

          {/* Desktop Center Search Bar (Hidden on mobile, placed below for true mobile layout) */}
          <div className="hidden md:block flex-1 max-w-xl mx-auto min-w-[200px]">
            <div className="relative w-full flex items-center">
              <Search className="w-4 h-4 text-[#6C7B89] dark:text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={t('Search products, stores and services…')}
                aria-label={t('Search products, stores and services')}
                className="w-full h-10 pl-10 pr-24 bg-white/95 text-[#12202C] placeholder-[#6C7B89] text-xs sm:text-sm rounded-full border border-transparent focus:border-[#8df7c1] focus:bg-white transition-all shadow-[0_2px_10px_-4px_rgb(var(--shadow-tint)/0.35)] dark:bg-[#0B2134] dark:text-[#F1F5F9] dark:placeholder-[#91A4B6] dark:focus:border-[#8df7c1]/70 dark:focus:bg-[#0E2A42]"
              />
              {searchQuery && (
                <button
                  onClick={() => onSearchChange('')}
                  className="absolute right-16 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-white p-1 cursor-pointer"
                  aria-label={t('Clear search')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={scrollToResults}
                className="absolute right-1 top-1 bottom-1 px-3.5 bg-gradient-to-r from-[#00875A] to-[#00A36C] hover:from-[#00704A] hover:to-[#00875A] text-white text-xs font-bold rounded-full flex items-center gap-1 transition-all shadow-sm cursor-pointer shrink-0"
              >
                <Search className="w-3 h-3" />
                <span className="hidden lg:inline">{t('Search')}</span>
              </button>
            </div>
          </div>

          {/* Right Action Controls: Location, Wishlist, Cart, Theme, Sign In */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {/* 1. Contextual Delivery Location Selector (Desktop/Tablet) */}
            <button
              onClick={onOpenLocationPicker}
              className="hidden lg:flex items-center gap-1.5 text-xs text-[#cce6fe] hover:text-white px-2.5 sm:px-3 py-1.5 rounded-full hover:bg-white/10 transition-colors cursor-pointer"
              title={t('Change Delivery Destination')}
            >
              <MapPin className="w-3.5 h-3.5 text-[#8df7c1] shrink-0" />
              <div className="flex flex-col text-left leading-tight">
                <span className="text-[10px] text-[#7ba7cf]">{t('Deliver to')}</span>
                <span className="truncate max-w-[85px] sm:max-w-[100px] font-semibold">{deliveryLabel(currentLocation)}</span>
              </div>
              <ChevronDown className="w-3 h-3 text-[#7ba7cf] shrink-0" />
            </button>

            {/* Install ABU as an app, where the browser can do it in one step */}
            <InstallAppButton className="max-sm:hidden" />

            {/* 2. Wishlist (Saved Items) */}
            <button
              onClick={onOpenWishlist}
              className="max-sm:hidden relative p-2 text-[#cce6fe] hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer flex items-center justify-center shrink-0 min-w-[36px] min-h-[36px]"
              title={t('Saved Items / Wishlist')}
              aria-label={t('Wishlist')}
            >
              <Heart className="w-4 h-4" />
              {wishlistCount > 0 && (
                <span className="absolute 0 top-0.5 right-0.5 bg-[#D84315] text-white text-[9px] font-extrabold h-4 w-4 rounded-full flex items-center justify-center ring-2 ring-[#002541]">
                  {wishlistCount}
                </span>
              )}
            </button>

            {/* 3. Shopping Cart */}
            <button
              onClick={onOpenCart}
              className="relative flex items-center justify-center gap-1 sm:gap-1.5 max-sm:h-11 max-sm:w-11 max-sm:rounded-xl px-2.5 py-1.5 sm:px-3 rounded-full bg-[#0b3b60] hover:bg-[#144b77] text-white text-xs font-semibold transition-all shadow-2xs hover:shadow-md cursor-pointer shrink-0 border border-[#7ba7cf]/30 min-h-[36px]"
              title={t('View Shopping Cart')}
              aria-label={t('Cart')}
            >
              <div className="relative">
                <ShoppingCart className="w-5 h-5 sm:w-4 sm:h-4 text-[#8df7c1]" />
                {cartCount > 0 && (
                  <span className="absolute -top-2 -right-2.5 bg-[#00875A] text-white text-[9px] font-black h-3.5 min-w-3.5 px-0.5 rounded-full flex items-center justify-center ring-1 ring-[#002541]">
                    {cartCount}
                  </span>
                )}
              </div>
              <span className="hidden sm:inline font-bold">{t('Cart')}</span>
            </button>

            {/* English, French or Portuguese */}
            <LanguagePicker className="shrink-0 max-sm:hidden" />

            {/* Light / Dark Mode Toggle */}
            {onToggleTheme && (
              <ThemeToggle theme={theme} onToggle={onToggleTheme} className="shrink-0 max-sm:hidden" />
            )}

            {/* Administrative entry - only visible to admins */}
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenCMS}
                className="flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#8df7c1]/45 bg-[#0b3b60] px-2.5 text-[#8df7c1] transition-colors hover:bg-[#144b77] hover:text-white cursor-pointer"
                title={t('Open Admin Dashboard')}
                aria-label={t('Open admin dashboard')}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden text-xs font-bold leading-none sm:inline">{t('Admin')}</span>
              </button>
            )}

            {/* Notification center: badge and latest updates. */}
            {currentUser && notifications && <NotificationBell {...notifications} />}

            {/* Application inbox: decisions and receipts for this merchant's submissions. */}
            {currentUser && onOpenInbox && (
              <button
                type="button"
                onClick={onOpenInbox}
                className="relative flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-full p-2 text-[#cce6fe] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                title={t('Inbox')}
                aria-label={
                  inboxUnreadCount > 0
                    ? t('Inbox, {inboxUnreadCount} unread', { inboxUnreadCount })
                    : t('Inbox')
                }
              >
                <Inbox className="h-4 w-4" />
                {inboxUnreadCount > 0 && (
                  <span className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D84315] px-1 text-[9px] font-extrabold leading-none text-white ring-2 ring-[#002541]">
                    {inboxUnreadCount > 9 ? '9+' : inboxUnreadCount}
                  </span>
                )}
              </button>
            )}

            {/* 4. Sign In / User Account */}
            {currentUser ? (
              <div className="flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => onOpenAuth?.()}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#8df7c1]/50 bg-[#0b3b60] px-0 text-white transition-all hover:bg-[#144b77] sm:h-auto sm:w-auto sm:gap-2 sm:px-3 sm:py-1.5"
                  title={t('View Account Profile')}
                >
                  <div className="relative shrink-0">
                    <img
                      src={currentUser.avatar}
                      alt={currentUser.name}
                      className="w-5 h-5 sm:w-6 sm:h-6 rounded-full object-cover border border-[#8df7c1]"
                    />
                    <span className="w-2 h-2 rounded-full bg-[#16A34A] absolute -bottom-0.5 -right-0.5 ring-1 ring-[#002541]"></span>
                  </div>
                  <div className="hidden flex-col text-left leading-none sm:flex">
                    <span className="text-[10px] sm:text-[11px] text-[#8df7c1] font-bold">{t('Hi,')}{' '}{currentUser.name.split(' ')[0]}</span>
                    <span className="text-[9px] text-white/80 font-medium hidden sm:inline mt-0.5">{t('Account')}</span>
                  </div>
                </button>
              </div>
            ) : (
              <>
              {/* Phones: one quiet link; the account panel in the bottom bar has the rest. */}
              <button
                type="button"
                onClick={() => onOpenAuth?.('signin')}
                className="order-first flex h-11 shrink-0 items-center px-2.5 text-sm font-bold text-[#8df7c1] hover:text-white sm:hidden"
              >
                {t('Sign in')}
              </button>
              <div className="hidden items-center gap-1.5 sm:flex">
                <button
                  type="button"
                  onClick={() => onOpenAuth?.('signin')}
                  className="flex h-9 shrink-0 items-center justify-center rounded-full border border-[#8df7c1]/60 bg-transparent px-3.5 text-xs font-bold text-[#8df7c1] transition-colors hover:border-[#8df7c1] hover:bg-[#8df7c1]/10"
                  title={t('Sign In')}
                  aria-label={t('Sign In')}
                >
                  {t('Sign In')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth?.('signup')}
                  aria-busy={isAuthLoading}
                  className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#00875A] px-3.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#00704A]"
                  title={t('Sign Up for a free ABU account')}
                  aria-label={t('Sign Up')}
                >
                  {isAuthLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  {t('Sign Up')}
                </button>
              </div>
              </>
            )}
          </div>
        </div>

        {/* Mobile Search Row & Delivery Location Strip */}
        <div className="block md:hidden mt-2.5 w-full">
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              (document.activeElement as HTMLElement | null)?.blur();
              scrollToResults();
            }}
            className="relative w-full flex items-center"
          >
            <Search className="w-5 h-5 text-[#3E5363] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t('Search products, stores and services…')}
              aria-label={t('Search products, stores and services')}
              className="w-full h-12 pl-11 pr-10 bg-[#F4F7FA] text-[#0B1F2E] placeholder-[#5B6B78] text-[15px] rounded-2xl border border-transparent focus:border-[#8df7c1] focus:bg-white transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center text-[#5B6B78] hover:text-[#0B1F2E] cursor-pointer"
                aria-label={t('Clear search')}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </form>

          {/* Folds away while scrolling so the header stays small. */}
          <div
            className={`grid transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none ${
              scrolled ? 'max-sm:grid-rows-[0fr] max-sm:opacity-0' : 'grid-rows-[1fr] opacity-100'
            }`}
          >
            <div className="overflow-hidden">
              <button
                type="button"
                onClick={onOpenLocationPicker}
                tabIndex={scrolled ? -1 : 0}
                className="mt-1.5 flex h-8 items-center gap-1.5 text-[13px] text-[#B9C9D6] hover:text-white cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 shrink-0 text-[#8df7c1]" aria-hidden="true" />
                <span className="truncate">
                  {t('Deliver to')}{' '}<strong className="font-bold text-white">{deliveryLabel(currentLocation)}</strong>
                  <span className="text-[#9FB3C4]"> · {t(currentLocation.transitTime)}</span>
                </span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

      </div>
    </header>
  );
};
