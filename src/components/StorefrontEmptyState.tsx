import React from 'react';
import {
  ArrowRight,
  CalendarDays,
  MapPin,
  PackageOpen,
  Phone,
  SearchX,
  ShieldCheck,
  Store,
} from 'lucide-react';
import type { VendorStore } from '../types';
import { t } from '../lib/i18n';
import { sizedImage } from '../lib/imageUrl';

interface StorefrontEmptyStateProps {
  store: VendorStore;
  /** True when the store has items but the active filters hide them. */
  filtered: boolean;
  onClearFilters: () => void;
  onBrowseStores: () => void;
  onContinueShopping: () => void;
}

const phoneHref = (phone: string) => {
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return `tel:${digits}`;
  if (digits.startsWith('232')) return `tel:+${digits}`;
  return `tel:+232${digits.replace(/^0/, '')}`;
};

const phoneLabel = (phone: string) => {
  const digits = phone.replace(/[^\d]/g, '');
  return digits.startsWith('232') ? `+${digits}` : `+232 ${digits}`;
};

const approvedLabel = (store: VendorStore) => {
  if (!store.createdAt) return null;
  const date = new Date(store.createdAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

/**
 * A storefront with nothing to show should still feel like a real shop. This state keeps
 * the merchant's identity visible and offers useful next steps (contact, browse other
 * verified stores), instead of the generic marketplace "no results" card.
 */
export const StorefrontEmptyState: React.FC<StorefrontEmptyStateProps> = ({
  store,
  filtered,
  onClearFilters,
  onBrowseStores,
  onContinueShopping,
}) => {
  const approved = approvedLabel(store);
  const Icon = filtered ? SearchX : PackageOpen;

  return (
    <section
      className="relative overflow-hidden rounded-2xl border border-[#E3E9EF] bg-white shadow-[var(--shadow-card)] dark:border-[#1C2C3A] dark:bg-[#0F1B26]"
      aria-labelledby="storefront-empty-title"
    >
      <div
        className="pointer-events-none absolute -right-20 -top-24 h-60 w-60 rounded-full bg-[#00875A]/10 blur-2xl dark:bg-[#8df7c1]/10"
        aria-hidden="true"
      />
      <div className="relative flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:gap-6 sm:p-8">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#E3E9EF] bg-[#F5F8FC] dark:border-[#1C2C3A] dark:bg-[#0A141D] sm:h-16 sm:w-16">
          <img
            src={sizedImage(store.logo, 160)}
            width={64}
            height={64}
            alt=""
            referrerPolicy="no-referrer"
            onError={(e) => {
              (e.target as HTMLImageElement).src =
                'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect fill="%230b3b60" width="100" height="100"/><text fill="%23ffffff" font-family="sans-serif" font-size="28" font-weight="bold" x="50%" y="60%" text-anchor="middle">ABU</text></svg>';
            }}
            className="h-full w-full object-cover"
          />
        </div>

        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#00875A]/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#00704A] dark:bg-[#8df7c1]/10 dark:text-[#8df7c1]">
            <Store className="h-3 w-3" aria-hidden="true" />
            {filtered ? t('No matching items') : t('Verified storefront · Catalog in progress')}
          </span>

          <h3
            id="storefront-empty-title"
            className="mt-2.5 text-lg font-extrabold tracking-tight text-[#12202C] dark:text-white sm:text-xl"
          >
            {filtered ? t('No items match these filters') : t('{name} is getting its shelves ready', { name: store.name })}
          </h3>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-[#5B6B78] dark:text-slate-300 sm:text-sm">
            {filtered
              ? t('This store has items listed, but none match your current search or filters. Clear them to see everything {name} offers.', { name: store.name })
              : t('{name} is verified and approved, but has not published a product catalog yet. Check back soon, contact the merchant, or explore other verified stores on ABU.', { name: store.name })}
          </p>

          <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-semibold text-[#5B6B78] dark:text-slate-300">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E3E9EF] bg-[#F7FAFC] px-2.5 py-1 dark:border-[#1C2C3A] dark:bg-[#0A141D]">
              <MapPin className="h-3 w-3 text-[#0B3B60] dark:text-[#38BDF8]" aria-hidden="true" />
              {store.locationHub}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E3E9EF] bg-[#F7FAFC] px-2.5 py-1 dark:border-[#1C2C3A] dark:bg-[#0A141D]">
              <ShieldCheck className="h-3 w-3 text-[#00875A] dark:text-[#8df7c1]" aria-hidden="true" />
              {t('Verified merchant')}
            </span>
            {approved && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#E3E9EF] bg-[#F7FAFC] px-2.5 py-1 dark:border-[#1C2C3A] dark:bg-[#0A141D]">
                <CalendarDays className="h-3 w-3 text-[#0B3B60] dark:text-[#38BDF8]" aria-hidden="true" />
                {t('Approved')}{' '}{approved}
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {filtered ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#0B3B60] px-4 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#00875A] dark:bg-[#00875A] dark:hover:bg-[#00704A]"
              >
                {t('Clear filters')}
              </button>
            ) : (
              <button
                type="button"
                onClick={onBrowseStores}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-[#0B3B60] px-4 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#00875A] dark:bg-[#00875A] dark:hover:bg-[#00704A]"
              >
                {t('Browse verified stores')}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            {!filtered && store.phone && (
              <a
                href={phoneHref(store.phone)}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[#0B3B60]/25 bg-white px-4 text-xs font-bold text-[#0B3B60] transition-colors hover:border-[#0B3B60] hover:bg-[#F0F6FB] dark:border-[#38BDF8]/35 dark:bg-transparent dark:text-[#8fd3ff] dark:hover:bg-[#13222F]"
              >
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                {t('Call store')}
                <span className="hidden font-semibold sm:inline">· {phoneLabel(store.phone)}</span>
              </a>
            )}

            <button
              type="button"
              onClick={onContinueShopping}
              className="inline-flex h-9 items-center justify-center rounded-full px-3 text-xs font-bold text-[#5B6B78] transition-colors hover:bg-[#F0F4F8] hover:text-[#12202C] dark:text-slate-300 dark:hover:bg-[#13222F] dark:hover:text-white"
            >
              {filtered ? t('Keep shopping') : t('Continue shopping')}
            </button>
          </div>
        </div>

        <div className="hidden w-40 shrink-0 rounded-xl border border-[#E3E9EF] bg-[#F7FAFC] p-4 text-center dark:border-[#1C2C3A] dark:bg-[#0A141D] lg:block">
          <Icon className="mx-auto h-6 w-6 text-[#0B3B60] dark:text-[#38BDF8]" aria-hidden="true" />
          <p className="mt-2 text-[11px] font-extrabold uppercase tracking-wider text-[#5B6B78] dark:text-slate-400">
            {filtered ? t('Try again') : t('Meanwhile')}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-[#5B6B78] dark:text-slate-300">
            {filtered
              ? t('Clear the filters or search for something else.')
              : t('Explore the full catalog or visit another verified merchant.')}
          </p>
        </div>
      </div>
    </section>
  );
};

/** Placeholder cards keep the grid stable while a storefront catalog is requested. */
export const StorefrontCatalogSkeleton: React.FC = () => (
  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6" role="status">
    <span className="sr-only">{t('Loading store catalog…')}</span>
    {Array.from({ length: 6 }).map((_, index) => (
      <div
        key={index}
        className="overflow-hidden rounded-xl border border-[#E3E9EF] bg-white shadow-[var(--shadow-card)] dark:border-[#1C2C3A] dark:bg-[#0F1B26]"
        aria-hidden="true"
      >
        <div className="aspect-square w-full animate-pulse bg-[#EDF1F5] dark:bg-[#13222F]" />
        <div className="space-y-2 p-2.5">
          <div className="h-2 w-2/3 animate-pulse rounded-full bg-[#EDF1F5] dark:bg-[#13222F]" />
          <div className="h-2.5 w-full animate-pulse rounded-full bg-[#EDF1F5] dark:bg-[#13222F]" />
          <div className="h-2.5 w-4/5 animate-pulse rounded-full bg-[#EDF1F5] dark:bg-[#13222F]" />
          <div className="h-4 w-1/2 animate-pulse rounded-full bg-[#EDF1F5] dark:bg-[#13222F]" />
        </div>
      </div>
    ))}
  </div>
);
