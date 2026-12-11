import React from 'react';
import { ChevronDown, Heart, Inbox, Loader2, MapPin, Search, ShieldCheck, ShoppingCart, X } from 'lucide-react';
import { LocationNode, Category, UserProfile, ViewMode } from '../types';
import { AbuLogo } from './AbuLogo';
import { ThemeToggle } from './ThemeToggle';
import { NotificationBell } from './NotificationBell';
import { ThemeMode } from '../lib/theme';
import type { AppNotification } from '../services/api';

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
    isLoading: boolean;
    onOpenAll: () => void;
    onMarkAllRead: () => Promise<void>;
    onRead: (id: string) => Promise<void>;
  };
}

const SearchField: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  className?: string;
}> = ({ value, onChange, onSubmit, className = '' }) => (
  <form
    role="search"
    className={`relative ${className}`}
    onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#5B6B78]" aria-hidden="true" />
    <input
      type="text"
      enterKeyHint="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label="Search ABU"
      placeholder="Search products and stores"
      className="h-11 w-full rounded-full border-0 bg-white pl-11 pr-11 text-base text-[#12202C] placeholder-[#5B6B78] outline-offset-2 focus:outline-2 focus:outline-[#8df7c1] md:text-[15px]"
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-[#5B6B78] hover:text-[#12202C] cursor-pointer"
        aria-label="Clear search"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    )}
  </form>
);

const CountBadge: React.FC<{ count: number }> = ({ count }) =>
  count > 0 ? (
    <span className="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#8df7c1] px-1 text-[11px] font-semibold tabular-nums leading-none text-[#002541]">
      {count > 9 ? '9+' : count}
    </span>
  ) : null;

const iconButton =
  'relative grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#d0e4ff] transition-colors hover:bg-white/10 hover:text-white cursor-pointer';

const PLACES: Array<[ViewMode, string]> = [
  ['stores', 'Stores'],
  ['services', 'Artisans'],
  ['property', 'Property'],
];

export const Header: React.FC<HeaderProps> = ({
  currentLocation,
  onOpenLocationPicker,
  onOpenAuth,
  cartCount,
  wishlistCount,
  onOpenCart,
  onOpenWishlist,
  searchQuery,
  onSearchChange,
  onSelectCategory,
  activeView,
  onSelectView,
  currentUser,
  theme = 'light',
  onToggleTheme,
  onOpenCMS,
  isAdmin,
  isAuthLoading = false,
  inboxUnreadCount = 0,
  onOpenInbox,
  notifications,
}) => {
  // Results filter live as the visitor types; submitting takes them to the results.
  const showResults = () => {
    const target = document.getElementById('catalog-results') ?? document.getElementById('main-content');
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  const changeSearch = (value: string) => {
    onSearchChange(value);
    if (value.trim() && activeView !== 'marketplace') onSelectView('marketplace');
  };
  const place = currentLocation.name.split('(')[0].trim();

  return (
    <header className="sticky top-0 z-40 w-full bg-[#002541] pt-[env(safe-area-inset-top,0px)] text-white">
      <div className="mx-auto max-w-[1280px] px-4 py-2.5 sm:px-6 md:py-3.5">
        <div className="flex items-center gap-2 md:gap-6">
          <button
            type="button"
            onClick={() => {
              onSelectView('marketplace');
              onSelectCategory('All');
            }}
            className="flex shrink-0 items-center gap-2.5 text-left cursor-pointer"
            aria-label="ABU Marketplace Home"
          >
            <AbuLogo size={36} className="shrink-0" />
            <span className="text-xl font-semibold leading-none tracking-tight">ABU</span>
          </button>

          <nav aria-label="Sections" className="hidden items-center gap-1 md:flex">
            {PLACES.map(([view, label]) => (
              <button
                key={view}
                type="button"
                onClick={() => onSelectView(view)}
                aria-current={activeView === view ? 'page' : undefined}
                className={`h-10 rounded-full px-3 text-sm font-medium transition-colors cursor-pointer ${
                  activeView === view ? 'bg-white/15 text-white' : 'text-[#d0e4ff] hover:bg-white/10 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <SearchField
            value={searchQuery}
            onChange={changeSearch}
            onSubmit={showResults}
            className="hidden min-w-[180px] flex-1 md:block"
          />

          <div className="ml-auto flex shrink-0 items-center gap-0.5 md:gap-1">
            <button
              type="button"
              onClick={onOpenLocationPicker}
              className="flex h-10 items-center gap-1.5 rounded-full px-2.5 text-sm text-[#d0e4ff] transition-colors hover:bg-white/10 hover:text-white md:hidden lg:flex cursor-pointer"
              title={`Delivering to ${place}`}
              aria-label={`Deliver to ${place}. Change`}
            >
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className={`truncate ${currentUser ? 'hidden max-w-[100px] min-[430px]:inline' : 'max-w-[110px]'}`}>{place}</span>
              <ChevronDown className={`h-3.5 w-3.5 shrink-0 ${currentUser ? 'hidden min-[430px]:block' : ''}`} aria-hidden="true" />
            </button>

            {isAdmin && (
              <button type="button" onClick={onOpenCMS} className={iconButton} title="Admin" aria-label="Open admin dashboard">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            {currentUser && notifications && <NotificationBell {...notifications} />}

            {currentUser && onOpenInbox && (
              <button
                type="button"
                onClick={onOpenInbox}
                className={iconButton}
                title="Application inbox"
                aria-label={
                  inboxUnreadCount > 0 ? `Application inbox, ${inboxUnreadCount} unread` : 'Application inbox'
                }
              >
                <Inbox className="h-5 w-5" aria-hidden="true" />
                <CountBadge count={inboxUnreadCount} />
              </button>
            )}

            <button type="button" onClick={onOpenWishlist} className={iconButton} title="Saved items" aria-label="Wishlist">
              <Heart className="h-5 w-5" aria-hidden="true" />
              <CountBadge count={wishlistCount} />
            </button>

            {/* On phones the cart, account and theme live in the bottom bar and footer. */}
            <button type="button" onClick={onOpenCart} className={`${iconButton} max-md:hidden`} title="Cart" aria-label="Cart">
              <ShoppingCart className="h-5 w-5" aria-hidden="true" />
              <CountBadge count={cartCount} />
            </button>

            {onToggleTheme && <ThemeToggle theme={theme} onToggle={onToggleTheme} className="max-lg:hidden" />}

            {currentUser ? (
              <button
                type="button"
                onClick={() => onOpenAuth?.()}
                className="ml-1 hidden h-10 w-10 shrink-0 place-items-center rounded-full transition-colors hover:bg-white/10 md:grid cursor-pointer"
                title="View Account Profile"
                aria-label={`Your account, ${currentUser.name}`}
              >
                <img src={currentUser.avatar} alt="" className="h-8 w-8 rounded-full object-cover" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth?.('signin')}
                aria-busy={isAuthLoading}
                className="ml-1 hidden h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-white px-5 text-sm font-semibold text-[#002541] transition-colors hover:bg-[#e6f0f8] md:flex cursor-pointer"
              >
                {isAuthLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Sign In
              </button>
            )}
          </div>
        </div>

        <SearchField value={searchQuery} onChange={changeSearch} onSubmit={showResults} className="mt-2 md:hidden" />
      </div>
    </header>
  );
};
