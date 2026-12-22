import React from 'react';
import { 
  Building2, 
  MapPin, 
  CheckCircle2, 
  Star, 
  Package, 
  Phone, 
  ArrowRight, 
  PlusCircle,
  ShieldCheck
} from 'lucide-react';
import { VendorStore } from '../types';
import { isNewStore } from '../lib/newStores';
import { t } from '../lib/i18n';
import { sizedImage } from '../lib/imageUrl';

interface StoresDirectoryViewProps {
  stores: VendorStore[];
  onSelectStore: (store: VendorStore) => void;
  onOpenCreateStore: () => void;
  /** Opening a store is a selling tool, shown only in the Selling experience. */
  showCreateStoreCta?: boolean;
  /** True while the approved-store list is still being read. */
  isLoading?: boolean;
}

export const StoresDirectoryView: React.FC<StoresDirectoryViewProps> = ({
  stores,
  onSelectStore,
  onOpenCreateStore,
  showCreateStoreCta = true,
  isLoading = false,
}) => {
  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 w-full max-w-full overflow-hidden">
      {/* Hero Strip */}
      <div className="bg-gradient-to-r from-[#002541] to-[#0B3B60] text-white p-4 sm:p-6 rounded-lg mb-6 border border-[#144b77] shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 w-full">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="bg-[#00875A] text-white text-[10px] uppercase font-extrabold px-2 py-0.5 rounded tracking-wider">
              {t('Verified Merchant Network')}
            </span>
            <span className="text-xs text-[#8df7c1] font-semibold">
              {t('· Physical Showrooms Across Sierra Leone')}
            </span>
          </div>
          <h2 className="text-lg sm:text-2xl font-extrabold text-white leading-tight">
            {t('Official Merchant Storefronts & Distributors')}
          </h2>
          <p className="text-xs sm:text-sm text-[#cce6fe] mt-1 max-w-2xl leading-relaxed">
            {t('Browse verified electronics importers, solar distributors, home emporiums, and fashion boutiques on ABU Marketplace. Every merchant operates inspected inventory with buyer protection.')}
          </p>
          <p className="text-[11px] text-[#8df7c1] mt-1.5 max-w-2xl leading-relaxed">
            {t('Verified means ABU reviewed the merchant\'s identity, contact details and physical location. A storefront lists only that merchant\'s own managed catalog; products from other verified sellers appear in the main marketplace catalog.')}
          </p>
        </div>

        {showCreateStoreCta && (
          <button
            onClick={onOpenCreateStore}
            className="bg-[#D84315] hover:bg-[#b12d00] text-white px-4 py-2.5 rounded font-bold text-xs sm:text-sm flex items-center gap-2 shadow-md transition-all shrink-0 cursor-pointer w-full sm:w-auto justify-center"
          >
            <Building2 className="w-4 h-4" />
            <span>{t('Open a Verified Store')}</span>
          </button>
        )}
      </div>

      {/* Stores Grid — approved merchants only, newest approval first */}
      {stores.length === 0 ? (
        isLoading ? (
          <div className="rounded-lg border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#111D27] p-8 text-center shadow-2xs" role="status">
            <Building2 className="w-8 h-8 mx-auto text-[#0B3B60] dark:text-[#38BDF8] animate-pulse" aria-hidden="true" />
            <h3 className="mt-2 text-sm font-extrabold text-[#1A242D] dark:text-[#F1F5F9]">
              {t('Loading verified storefronts…')}
            </h3>
            <p className="mt-1 text-xs text-[#5B6874] dark:text-slate-400">
              {t('Fetching the current approved merchant directory.')}
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#111D27] p-8 text-center shadow-2xs">
            <Building2 className="w-8 h-8 mx-auto text-[#0B3B60] dark:text-[#38BDF8]" aria-hidden="true" />
            <h3 className="mt-2 text-sm font-extrabold text-[#1A242D] dark:text-[#F1F5F9]">
              {t('No approved storefronts yet')}
            </h3>
            <p className="mt-1 text-xs text-[#5B6874] dark:text-slate-400">
              {t('Newly approved merchants will appear here automatically once an admin reviews their store application.')}
            </p>
          </div>
        )
      ) : (
      <>
      <p className="mb-3 rounded-lg border border-[#DCE1E5] dark:border-[#1E2E3D] bg-white dark:bg-[#111D27] px-3 py-2 text-[11px] leading-relaxed text-[#5B6874] dark:text-slate-400">
        {t('Counts are specific to each storefront: “Merchant orders” is what that merchant has reported, and “Live listings” is what it currently has on sale. Rating and review counts on a product come from buyers of that item, so they can differ from a store\'s total order count. A store with no live listings is still open for contact and will show its products here once the merchant publishes them.')}
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 w-full">
        {stores.map((store) => (
          <div
            key={store.id}
            className="bg-white dark:bg-[#0F1B26] rounded-xl border border-[#E3E9EF] dark:border-[#1C2C3A] p-5 flex flex-col justify-between shadow-[var(--shadow-card)] hover:border-[#0B3B60]/70 dark:hover:border-[#38BDF8]/60 hover:shadow-[var(--shadow-card-hover)] hover:-translate-y-0.5 transition-all duration-200 w-full"
          >
            <div>
              <div className="flex items-start gap-3 mb-3">
                <div className="w-14 h-14 rounded bg-[#F8F9FA] dark:bg-[#0E1720] overflow-hidden shrink-0 border border-[#DCE1E5] dark:border-[#1E2E3D] flex items-center justify-center">
                  <img
                    src={sizedImage(store.logo, 160)}
                    width={56}
                    height={56}
                    loading="lazy"
                    alt={store.name}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect fill="%230b3b60" width="100" height="100"/><text fill="%23ffffff" font-family="sans-serif" font-size="28" font-weight="bold" x="50%" y="60%" text-anchor="middle">ABU</text></svg>';
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <h3 className="font-extrabold text-sm sm:text-base text-[#1A242D] dark:text-[#F1F5F9] truncate">
                      {store.name}
                    </h3>
                    <CheckCircle2 className="w-4 h-4 text-[#00875A] shrink-0" />
                    {isNewStore(store) && (
                      <span className="shrink-0 rounded bg-[#D84315] px-1.5 py-0.5 text-[9px] font-extrabold uppercase leading-none tracking-wide text-white">
                        {t('New')}
                      </span>
                    )}
                  </div>

                  {store.tagline && (
                    <p className="text-xs font-semibold text-[#0B3B60] dark:text-[#38BDF8] line-clamp-1">
                      {store.tagline}
                    </p>
                  )}

                  <div className="flex items-center gap-2 text-[11px] text-[#5B6874] dark:text-slate-400 mt-1 flex-wrap">
                    <span className="flex items-center gap-0.5">
                      <MapPin className="w-3 h-3 text-[#5B6874] dark:text-slate-400" />
                      <span>{store.locationHub}</span>
                    </span>
                    <span>·</span>
                    <span>{t('Est.')}{' '}{store.establishedYear}</span>
                  </div>
                </div>
              </div>

              {store.description && (
                <p className="text-xs text-[#41474d] dark:text-slate-300 leading-relaxed mb-3 line-clamp-2">
                  {store.description}
                </p>
              )}

              <div className="bg-[#F5F8FC] dark:bg-[#0A141D] p-3 rounded-xl border border-[#E3E9EF] dark:border-[#1C2C3A] grid grid-cols-3 gap-2 text-center text-xs mb-3.5">
                <div>
                  <span className="text-[10px] text-[#5B6874] dark:text-slate-400 block">{t('Rating')}</span>
                  {store.reviewsCount > 0 ? (
                    <span className="font-extrabold text-[#d97706] flex items-center justify-center gap-0.5">
                      <Star className="w-3 h-3 fill-[#d97706]" />
                      <span>{store.rating.toFixed(2)}</span>
                      <span className="text-[10px] font-semibold text-[#5B6874] dark:text-slate-400">
                        ({store.reviewsCount})
                      </span>
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-[#5B6874] dark:text-slate-400">
                      {t('No ratings yet')}
                    </span>
                  )}
                </div>
                <div title={t('Orders reported by this merchant on ABU')}>
                  <span className="text-[10px] text-[#5B6874] dark:text-slate-400 block">{t('Merchant orders')}</span>
                  <span className="font-bold text-[#1A242D] dark:text-slate-200 tabular-nums">
                    {store.totalSales > 0 ? `${store.totalSales}+` : t('None yet')}
                  </span>
                </div>
                <div title={t('Products this store currently lists on its own storefront')}>
                  <span className="text-[10px] text-[#5B6874] dark:text-slate-400 block">{t('Live listings')}</span>
                  <span className="font-bold text-[#0B3B60] dark:text-[#38BDF8] tabular-nums">
                    {store.productCount === 0 ? t('Opening soon') : (store.productCount === 1 ? t('1 item') : t('{count} items', { count: store.productCount }))}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#DCE1E5] dark:border-[#1E2E3D] flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[11px] text-[#5B6874] dark:text-slate-400 flex items-center gap-1">
                <Phone className="w-3 h-3 text-[#0B3B60] dark:text-[#38BDF8]" />
                <span>+232 {store.phone}</span>
              </div>

              <button
                onClick={() => onSelectStore(store)}
                className="px-3.5 py-2 bg-[#0B3B60] hover:bg-[#00875A] dark:bg-sky-600 dark:hover:bg-sky-700 text-white rounded-full text-xs font-bold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              >
                <span>{t('Browse Store Products')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
      </>
      )}
    </div>
  );
};
