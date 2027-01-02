import React from 'react';
import { 
  Sun, 
  Smartphone, 
  Headphones, 
  Home,
  Shirt, 
  Wrench, 
  LayoutGrid,
  UtensilsCrossed,
  Armchair,
  Sparkles,
  Baby,
  Trophy,
  Hammer,
  Bike,
  BookOpen,
  LandPlot
} from 'lucide-react';
import { Category, ViewMode } from '../types';
import { PROPERTY_LISTINGS } from '../data/propertyListings';
import { i18nKey, t } from '../lib/i18n';

interface CategoryIconRowProps {
  selectedCategory: Category;
  onSelectCategory: (cat: Category) => void;
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
}

export const CategoryIconRow: React.FC<CategoryIconRowProps> = ({
  selectedCategory,
  onSelectCategory,
  activeView,
  onSelectView,
}) => {
  const items = [
    {
      label: i18nKey('All Items'),
      sublabel: i18nKey('Full Catalog'),
      icon: LayoutGrid,
      color: '#0B3B60',
      bgColor: 'bg-blue-50 dark:bg-blue-950/40',
      textColor: 'text-blue-600 dark:text-blue-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('All');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'All',
    },
    {
      label: i18nKey('Groceries'),
      sublabel: i18nKey('Foods & Drinks'),
      icon: UtensilsCrossed,
      color: '#059669',
      bgColor: 'bg-emerald-50 dark:bg-emerald-950/40',
      textColor: 'text-emerald-600 dark:text-emerald-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Groceries & Non-Perishables');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Groceries & Non-Perishables',
    },
    {
      label: i18nKey('Furniture & Office'),
      sublabel: i18nKey('Desks & Chairs'),
      icon: Armchair,
      color: '#B6501E',
      bgColor: 'bg-amber-50 dark:bg-amber-950/40',
      textColor: 'text-amber-700 dark:text-amber-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Home & Office Furniture');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Home & Office Furniture',
    },
    {
      label: i18nKey('Appliances'),
      sublabel: i18nKey('Kitchen & Cleaning'),
      icon: Home,
      color: '#EA580C',
      bgColor: 'bg-orange-50 dark:bg-orange-950/40',
      textColor: 'text-orange-600 dark:text-orange-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Appliances & Utensils');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Appliances & Utensils',
    },
    {
      label: i18nKey('Solar & Power'),
      sublabel: i18nKey('Inverters & PV'),
      icon: Sun,
      color: '#D97706',
      bgColor: 'bg-amber-50 dark:bg-amber-950/40',
      textColor: 'text-amber-600 dark:text-amber-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Solar & Power');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Solar & Power',
    },
    {
      label: i18nKey('Phones & Tech'),
      sublabel: i18nKey('Tablets & SIM'),
      icon: Smartphone,
      color: '#0284C7',
      bgColor: 'bg-sky-50 dark:bg-sky-950/40',
      textColor: 'text-sky-600 dark:text-sky-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Phones & Tablets');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Phones & Tablets',
    },
    {
      label: i18nKey('Electronics'),
      sublabel: i18nKey('Audio & Sound'),
      icon: Headphones,
      color: '#6366F1',
      bgColor: 'bg-indigo-50 dark:bg-indigo-950/40',
      textColor: 'text-indigo-600 dark:text-indigo-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Electronics & Audio');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Electronics & Audio',
    },
    {
      label: i18nKey('Beauty & Hygiene'),
      sublabel: i18nKey('Perfumes & Care'),
      icon: Sparkles,
      color: '#EC4899',
      bgColor: 'bg-pink-50 dark:bg-pink-950/40',
      textColor: 'text-pink-600 dark:text-pink-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Beauty, Perfumes & Hygiene');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Beauty, Perfumes & Hygiene',
    },
    {
      label: i18nKey('Baby & Kids'),
      sublabel: i18nKey('Essentials & Toys'),
      icon: Baby,
      color: '#8B5CF6',
      bgColor: 'bg-purple-50 dark:bg-purple-950/40',
      textColor: 'text-purple-600 dark:text-purple-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Baby & Kids Toys');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Baby & Kids Toys',
    },
    {
      label: i18nKey('Sports & Jerseys'),
      sublabel: i18nKey('Gears & Boots'),
      icon: Trophy,
      color: '#10B981',
      bgColor: 'bg-emerald-50 dark:bg-emerald-950/40',
      textColor: 'text-emerald-600 dark:text-emerald-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Sports Gears & Jerseys');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Sports Gears & Jerseys',
    },
    {
      label: i18nKey('Tools & Safety'),
      sublabel: i18nKey('Drills & Boots'),
      icon: Hammer,
      color: '#E11D48',
      bgColor: 'bg-rose-50 dark:bg-rose-950/40',
      textColor: 'text-rose-600 dark:text-rose-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Power Tools & Safety Gear');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Power Tools & Safety Gear',
    },
    {
      label: i18nKey('Vehicles & E-Bikes'),
      sublabel: i18nKey('Bikes & Scooters'),
      icon: Bike,
      color: '#0D9488',
      bgColor: 'bg-teal-50 dark:bg-teal-950/40',
      textColor: 'text-teal-600 dark:text-teal-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Vehicles & E-Bikes');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Vehicles & E-Bikes',
    },
    {
      label: i18nKey('Books, Art & School'),
      sublabel: i18nKey('Art & Stationery'),
      icon: BookOpen,
      color: '#4F46E5',
      bgColor: 'bg-indigo-50 dark:bg-indigo-950/40',
      textColor: 'text-indigo-600 dark:text-indigo-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Books, Art & Stationery');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Books, Art & Stationery',
    },
    {
      label: i18nKey('Fashion'),
      sublabel: i18nKey('Wear & Shoes'),
      icon: Shirt,
      color: '#9333EA',
      bgColor: 'bg-purple-50 dark:bg-purple-950/40',
      textColor: 'text-purple-600 dark:text-purple-400',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Fashion & Footwear');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Fashion & Footwear',
    },
    {
      label: i18nKey('Artisans'),
      sublabel: i18nKey('Trade Pros'),
      icon: Wrench,
      color: '#00875A',
      bgColor: 'bg-emerald-50 dark:bg-emerald-950/40',
      textColor: 'text-emerald-600 dark:text-emerald-400',
      onClick: () => {
        onSelectView('services');
      },
      isActive: activeView === 'services',
    },
    {
      label: i18nKey('Property'),
      sublabel: PROPERTY_LISTINGS.length === 0 ? i18nKey('Coming soon') : i18nKey('Stays · Land · Autos'),
      icon: LandPlot,
      color: '#0B3B60',
      bgColor: 'bg-sky-50 dark:bg-sky-950/40',
      textColor: 'text-sky-700 dark:text-sky-300',
      onClick: () => {
        onSelectView('property');
      },
      isActive: activeView === 'property',
    },
    {
      label: i18nKey('Others'),
      sublabel: i18nKey('More & Mixed'),
      icon: LayoutGrid,
      color: '#60768A',
      bgColor: 'bg-slate-50 dark:bg-slate-800/40',
      textColor: 'text-slate-600 dark:text-slate-300',
      onClick: () => {
        onSelectView('marketplace');
        onSelectCategory('Others');
      },
      isActive: activeView === 'marketplace' && selectedCategory === 'Others',
    },
  ];

  return (
    <div id="category-scroll-container" className="max-w-[1440px] mx-auto px-3 sm:px-6 pt-3 pb-1 w-full max-w-full overflow-hidden scroll-mt-24">
      {/* Phones: one row of chips to swipe, so products start sooner. */}
      <nav aria-label={t('Shop by Category')} className="sm:hidden -mx-3 px-3 flex gap-2 overflow-x-auto no-scrollbar snap-x touch-pan-x pb-1">
        {items.map((item, idx) => (
          <button
            key={idx}
            type="button"
            onClick={item.onClick}
            aria-pressed={item.isActive}
            className={`h-10 shrink-0 snap-start rounded-full px-4 text-[13px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
              item.isActive
                ? 'bg-[#00875A] text-white'
                : 'bg-white text-slate-700 border border-[#E3E9EF] dark:bg-[#0E2233] dark:text-slate-200 dark:border-[#1B3347]'
            }`}
          >
            {t(item.label)}
          </button>
        ))}
      </nav>

      <div className="hidden sm:flex items-center justify-between mb-2.5">
        <h2 className="text-[13px] sm:text-[15px] font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
          {t('Shop by Category')}
        </h2>
        <button
          onClick={() => {
            onSelectView('marketplace');
            onSelectCategory('All');
          }}
          className="text-[11px] sm:text-xs text-[#00875A] hover:text-[#00704A] dark:text-emerald-400 dark:hover:text-emerald-300 hover:underline font-bold cursor-pointer shrink-0"
        >
          {t('View all items')} &gt;
        </button>
      </div>

      {/* Pure Icon-Based Category Cards (Zero Pictures/Photos, Smooth Mobile & Desktop Carousel with touch snap) */}
      <div className="hidden sm:flex gap-2 sm:gap-2.5 py-1 overflow-x-auto no-scrollbar scroll-smooth w-full pb-2 snap-x snap-mandatory touch-pan-x">
        {items.map((item, idx) => {
          const Icon = item.icon;
          return (
            <button
              key={idx}
              onClick={item.onClick}
              className={`flex flex-col items-center justify-center p-2 sm:p-2.5 rounded-2xl transition-all duration-200 group cursor-pointer border text-center shrink-0 w-[84px] sm:w-[102px] snap-start min-h-[92px] sm:min-h-[106px] ${
                item.isActive
                  ? 'bg-gradient-to-b from-[#0B3B60] to-[#002541] border-[#0B3B60] text-white shadow-[0_12px_24px_-16px_rgba(11,59,96,0.9)] ring-1 ring-[#8df7c1]/20 dark:from-[#00704A] dark:to-[#00563A] dark:border-[#00875A]'
                  : 'bg-white dark:bg-[#0F1B26] border-[#E3E9EF] dark:border-[#1C2C3A] hover:-translate-y-0.5 hover:border-[#0B3B60]/50 dark:hover:border-[#38BDF8]/50 hover:shadow-[0_10px_22px_-16px_rgba(11,59,96,0.75)] active:scale-[0.98]'
              }`}
            >
              {/* Icon Container */}
              <div 
                className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center transition-all duration-200 mb-1.5 ${
                  item.isActive
                    ? 'bg-white/15 text-[#8df7c1] shadow-inner scale-105'
                    : `${item.bgColor} ${item.textColor} group-hover:scale-105`
                }`}
              >
                <Icon className="w-4.5 h-4.5 sm:w-5.5 sm:h-5.5" strokeWidth={2.2} />
              </div>

              {/* Label */}
              <span
                className={`text-[10.5px] sm:text-[11px] font-extrabold leading-tight transition-colors text-center line-clamp-2 max-w-full block min-h-[26px] ${
                  item.isActive
                    ? 'text-white'
                    : 'text-slate-700 dark:text-slate-200 group-hover:text-slate-900 dark:group-hover:text-white'
                }`}
              >
                {t(item.label)}
              </span>

              {/* Sublabel */}
              <span className={`text-[9px] truncate block mt-0.5 max-w-full ${item.isActive ? 'text-[#d8f5e5]' : 'text-slate-400 dark:text-slate-400'}`}>
                {t(item.sublabel)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
