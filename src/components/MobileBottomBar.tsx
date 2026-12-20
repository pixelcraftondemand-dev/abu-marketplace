import React from 'react';
import { 
  ShoppingBag, 
  LayoutGrid,
  LandPlot, 
  Wrench, 
  Building2, 
  ShoppingCart,
  User
} from 'lucide-react';
import { Category, UserProfile, LocationNode, ViewMode } from '../types';
import { t } from '../lib/i18n';

interface MobileBottomBarProps {
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
  selectedCategory: Category;
  onSelectCategory: (cat: Category) => void;
  cartCount: number;
  onOpenCart: () => void;
  currentUser?: UserProfile | null;
  onOpenWhatsAppAuth?: (mode?: 'signin' | 'signup') => void;
}

export const MobileBottomBar: React.FC<MobileBottomBarProps> = ({
  activeView,
  onSelectView,
  selectedCategory,
  onSelectCategory,
  cartCount,
  onOpenCart,
  currentUser,
  onOpenWhatsAppAuth,
}) => {
  return (
    <nav
      aria-label={t('Mobile Navigation')}
      data-bottom-bar=""
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#002541]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#0B3B60] shadow-[0_-4px_16px_rgb(var(--shadow-tint)/0.08)] dark:shadow-[0_-4px_20px_rgb(var(--shadow-tint)/0.3)] transition-colors duration-200"
      style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom, 0.5rem))' }}
    >
      {/* Seven equal cells: at 320px each is ~44px wide, so icons sit at 18px and labels
          truncate rather than wrapping the bar onto a second row. */}
      <div className="grid grid-cols-7 h-14 items-center px-0.5 max-w-md mx-auto">
        {/* 1. Shop / Marketplace */}
        <button
          type="button"
          onClick={() => {
            onSelectView('marketplace');
            if (activeView === 'marketplace' && selectedCategory !== 'All') {
              onSelectCategory('All');
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] py-1 transition-all cursor-pointer relative ${
            activeView === 'marketplace' && selectedCategory === 'All'
              ? 'text-[#00875A] dark:text-[#8df7c1]'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
          aria-current={activeView === 'marketplace' && selectedCategory === 'All' ? 'page' : undefined}
          aria-label={t('Shop Catalog')}
        >
          <div className="relative">
            <ShoppingBag className="w-[18px] h-[18px]" strokeWidth={activeView === 'marketplace' && selectedCategory === 'All' ? 2.5 : 2} />
            {activeView === 'marketplace' && selectedCategory === 'All' && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#00875A] dark:bg-[#8df7c1] absolute -bottom-1 left-1/2 -translate-x-1/2" />
            )}
          </div>
          <span className="text-[9px] font-bold mt-1 leading-none tracking-tight truncate w-full text-center">{t('Shop')}</span>
        </button>

        {/* 2. Categories */}
        <button
          type="button"
          onClick={() => {
            onSelectView('marketplace');
            const catElem = document.getElementById('category-scroll-container');
            if (catElem) {
              catElem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] py-1 transition-all cursor-pointer relative ${
            activeView === 'marketplace' && selectedCategory !== 'All'
              ? 'text-[#00875A] dark:text-[#8df7c1]'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
          aria-current={activeView === 'marketplace' && selectedCategory !== 'All' ? 'page' : undefined}
          aria-label={t('Browse Categories')}
        >
          <div className="relative">
            <LayoutGrid className="w-[18px] h-[18px]" strokeWidth={activeView === 'marketplace' && selectedCategory !== 'All' ? 2.5 : 2} />
            {activeView === 'marketplace' && selectedCategory !== 'All' && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#00875A] dark:bg-[#8df7c1] absolute -bottom-1 left-1/2 -translate-x-1/2" />
            )}
          </div>
          <span className="text-[9px] font-bold mt-1 leading-none tracking-tight truncate w-full text-center">{t('Categories')}</span>
        </button>

        {/* 3. Property, Land & Vehicles */}
        <button
          type="button"
          onClick={() => {
            onSelectView('property');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] py-1 transition-all cursor-pointer relative ${
            activeView === 'property'
              ? 'text-[#00875A] dark:text-[#8df7c1]'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
          aria-current={activeView === 'property' ? 'page' : undefined}
          aria-label={t('Property, land and vehicles')}
        >
          <div className="relative">
            <LandPlot className="w-[18px] h-[18px]" strokeWidth={activeView === 'property' ? 2.5 : 2} />
            {activeView === 'property' && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#00875A] dark:bg-[#8df7c1] absolute -bottom-1 left-1/2 -translate-x-1/2" />
            )}
          </div>
          <span className="text-[9px] font-bold mt-1 leading-none tracking-tight truncate w-full text-center">{t('Property')}</span>
        </button>

        {/* 4. Blue-Collar Artisans */}
        <button
          type="button"
          onClick={() => {
            onSelectView('services');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] py-1 transition-all cursor-pointer relative ${
            activeView === 'services'
              ? 'text-[#00875A] dark:text-[#8df7c1]'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
          aria-current={activeView === 'services' ? 'page' : undefined}
          aria-label={t('Certified Artisans')}
        >
          <div className="relative">
            <Wrench className="w-[18px] h-[18px]" strokeWidth={activeView === 'services' ? 2.5 : 2} />
            {activeView === 'services' && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#00875A] dark:bg-[#8df7c1] absolute -bottom-1 left-1/2 -translate-x-1/2" />
            )}
          </div>
          <span className="text-[9px] font-bold mt-1 leading-none tracking-tight truncate w-full text-center">{t('Artisans')}</span>
        </button>

        {/* 5. Shopping Cart */}
        <button
          type="button"
          onClick={onOpenCart}
          className="flex flex-col items-center justify-center min-h-[44px] py-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer relative"
          aria-label={t('Shopping Cart')}
        >
          <div className="relative">
            <ShoppingCart className="w-[18px] h-[18px]" strokeWidth={2} />
            {cartCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 bg-[#00875A] text-white text-[9px] font-black h-4 min-w-4 px-1 rounded-full flex items-center justify-center shadow-xs">
                {cartCount}
              </span>
            )}
          </div>
          <span className="text-[9px] font-bold mt-1 leading-none tracking-tight truncate w-full text-center">{t('Cart')}</span>
        </button>

        {/* 6. Showroom Stores */}
        <button
          type="button"
          onClick={() => {
            onSelectView('stores');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className={`flex flex-col items-center justify-center min-h-[44px] py-1 transition-all cursor-pointer relative ${
            activeView === 'stores'
              ? 'text-[#00875A] dark:text-[#8df7c1]'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
          aria-current={activeView === 'stores' ? 'page' : undefined}
          aria-label={t('Stores and Showrooms')}
        >
          <div className="relative">
            <Building2 className="w-[18px] h-[18px]" strokeWidth={activeView === 'stores' ? 2.5 : 2} />
            {activeView === 'stores' && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#00875A] dark:bg-[#8df7c1] absolute -bottom-1 left-1/2 -translate-x-1/2" />
            )}
          </div>
          <span className="text-[9px] font-bold mt-1 leading-none tracking-tight truncate w-full text-center">{t('Stores')}</span>
        </button>

        {/* 7. Account / Sign In with Live User Avatar */}
        <button
          type="button"
          onClick={() => onOpenWhatsAppAuth?.(currentUser ? undefined : 'signin')}
          className="flex flex-col items-center justify-center min-h-[44px] py-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer relative"
          aria-label={currentUser ? t('User Profile') : t('Sign In')}
        >
          {currentUser ? (
            <div className="relative">
              <img
                src={currentUser.avatar}
                alt={currentUser.name}
                className="w-[18px] h-[18px] rounded-full object-cover border border-[#00875A]"
              />
              <span className="w-2 h-2 rounded-full bg-[#16A34A] absolute -bottom-0.5 -right-0.5 ring-1 ring-white dark:ring-[#002541]" />
            </div>
          ) : (
            <div className="relative">
              <User className="w-[18px] h-[18px]" strokeWidth={2} />
            </div>
          )}
          <span className="text-[9px] font-bold mt-1 leading-none tracking-tight truncate w-full text-center">
            {currentUser ? currentUser.name.split(' ')[0] : t('Sign In')}
          </span>
        </button>
      </div>
    </nav>
  );
};
