import React from 'react';
import { Building2, Home, ShoppingCart, User, Wrench, type LucideIcon } from 'lucide-react';
import { Category, UserProfile, ViewMode } from '../types';

interface MobileBottomBarProps {
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
  onSelectCategory: (cat: Category) => void;
  cartCount: number;
  onOpenCart: () => void;
  currentUser?: UserProfile | null;
  onOpenWhatsAppAuth?: (mode?: 'signin' | 'signup') => void;
}

/** Five places, each with room for a thumb and a readable label. */
export const MobileBottomBar: React.FC<MobileBottomBarProps> = ({
  activeView,
  onSelectView,
  onSelectCategory,
  cartCount,
  onOpenCart,
  currentUser,
  onOpenWhatsAppAuth,
}) => {
  const go = (view: ViewMode) => {
    onSelectView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const tabs: Array<{ label: string; name: string; icon: LucideIcon; active: boolean; onClick: () => void }> = [
    {
      label: 'Shop',
      name: 'Shop Catalog',
      icon: Home,
      active: activeView === 'marketplace',
      onClick: () => {
        onSelectCategory('All');
        go('marketplace');
      },
    },
    { label: 'Stores', name: 'Stores and Showrooms', icon: Building2, active: activeView === 'stores', onClick: () => go('stores') },
    { label: 'Artisans', name: 'Certified Artisans', icon: Wrench, active: activeView === 'services', onClick: () => go('services') },
    { label: 'Cart', name: 'Shopping Cart', icon: ShoppingCart, active: false, onClick: onOpenCart },
    {
      label: currentUser ? currentUser.name.split(' ')[0] : 'Sign in',
      name: currentUser ? 'User Profile' : 'Sign In',
      icon: User,
      active: false,
      onClick: () => onOpenWhatsAppAuth?.(currentUser ? undefined : 'signin'),
    },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E3E9EF] bg-white dark:border-[#1C2C3A] dark:bg-[#091118] md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="mx-auto grid h-16 max-w-md grid-cols-5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.name}
              type="button"
              onClick={tab.onClick}
              aria-label={tab.name}
              aria-current={tab.active ? 'page' : undefined}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#00875A] ${
                tab.active ? 'text-[#00704A] dark:text-[#8df7c1]' : 'text-[#5B6B78] dark:text-slate-400'
              }`}
            >
              <span className="relative">
                {tab.name === 'User Profile' && currentUser ? (
                  <img src={currentUser.avatar} alt="" className="h-[22px] w-[22px] rounded-full object-cover" />
                ) : (
                  <Icon className="h-[22px] w-[22px]" strokeWidth={tab.active ? 2.2 : 1.8} aria-hidden="true" />
                )}
                {tab.label === 'Cart' && cartCount > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#00875A] px-1 text-[11px] font-semibold tabular-nums text-white">
                    {cartCount}
                  </span>
                )}
              </span>
              <span className={`max-w-full truncate text-[11px] leading-none ${tab.active ? 'font-semibold' : 'font-medium'}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
