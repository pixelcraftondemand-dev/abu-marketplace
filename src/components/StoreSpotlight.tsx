import React from 'react';
import { BadgeCheck } from 'lucide-react';
import { VendorStore } from '../types';
import { SectionHeading } from './HomeFeed';
import { isNewStore } from '../lib/newStores';

interface StoreSpotlightProps {
  stores: VendorStore[];
  title: string;
  subtitle?: string;
  onSelectStore: (store: VendorStore) => void;
  onViewAll?: () => void;
  limit?: number;
}

/**
 * Compact storefront cards. Approved stores often have no listed products yet, so the
 * directory (not just the product grid) has to be able to surface them on the homepage
 * and in search results.
 */
export const StoreSpotlight: React.FC<StoreSpotlightProps> = ({
  stores,
  title,
  subtitle,
  onSelectStore,
  onViewAll,
  limit = 6,
}) => {
  if (stores.length === 0) return null;
  const shown = stores.slice(0, limit);

  return (
    <section className="w-full" aria-label={title}>
      <SectionHeading title={title} action={onViewAll ? 'All stores' : undefined} onAction={onViewAll} />
      {subtitle && <p className="-mt-3 mb-4 text-sm text-[#5B6B78] dark:text-slate-400">{subtitle}</p>}

      <ul className="grid border-t border-[#E3E9EF] dark:border-[#1C2C3A] md:grid-cols-3 md:gap-x-8">
        {shown.map((store) => (
          <li key={store.id} className="flex items-center gap-4 border-b border-[#E3E9EF] py-4 dark:border-[#1C2C3A]">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full bg-[#EEF1F4] dark:bg-[#15222E]">
              <img
                src={store.logo}
                alt={store.name}
                referrerPolicy="no-referrer"
                loading="lazy"
                onError={(e) => {
                  (e.target as HTMLImageElement).src =
                    'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect fill="%230b3b60" width="100" height="100"/><text fill="%23ffffff" font-family="sans-serif" font-size="28" font-weight="bold" x="50%" y="60%" text-anchor="middle">ABU</text></svg>';
                }}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <h3 className="truncate text-[15px] font-semibold text-[#12202C] dark:text-[#F1F5F9]">{store.name}</h3>
                {store.isVerified && (
                  <BadgeCheck className="h-4 w-4 shrink-0 text-[#00875A] dark:text-[#8df7c1]" aria-label="Verified store" />
                )}
              </div>
              <p className="truncate text-sm text-[#5B6B78] dark:text-slate-400">
                {store.locationHub}
                {store.productCount > 0
                  ? `, ${store.productCount} item${store.productCount === 1 ? '' : 's'}`
                  : isNewStore(store)
                    ? ', just opened'
                    : ''}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onSelectStore(store)}
              className="h-10 shrink-0 rounded-full border border-[#0B3B60] px-5 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-[#0B3B60] hover:text-white dark:border-slate-500 dark:text-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              Visit
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};
