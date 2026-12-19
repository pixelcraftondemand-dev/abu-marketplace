import React from 'react';
import { ArrowRight, Store, PackageOpen, ShieldCheck, Wrench } from 'lucide-react';
import { t } from '../lib/i18n';

interface MarketplaceEmptyStateProps {
  /** Opens the merchant hub so the visitor can open a store or list a product. */
  onStartSelling: () => void;
  /** Switches to the verified stores directory. */
  onBrowseStores: () => void;
  /** Switches to the blue-collar services directory. */
  onBrowseServices: () => void;
  /** True while the verified store directory is still being requested. */
  storesLoading?: boolean;
}

/**
 * The marketplace homepage when the public catalog is empty. This is the first
 * impression for a new marketplace, so it explains what will appear here and gives
 * merchants a direct way in, instead of showing a wall of empty category sections.
 */
export const MarketplaceEmptyState: React.FC<MarketplaceEmptyStateProps> = ({
  onStartSelling,
  onBrowseStores,
  onBrowseServices,
  storesLoading = false,
}) => (
  <section
    className="mx-auto w-full max-w-[1440px] px-3 py-6 sm:px-6 sm:py-10"
    aria-labelledby="marketplace-empty-title"
  >
    <div className="relative overflow-hidden rounded-2xl border border-[#E3E9EF] bg-white shadow-[var(--shadow-card)] dark:border-[#1C2C3A] dark:bg-[#0F1B26]">
      <div
        className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-[#00875A]/10 blur-3xl dark:bg-[#8df7c1]/10"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-28 -left-20 h-64 w-64 rounded-full bg-[#0B3B60]/10 blur-3xl dark:bg-[#38BDF8]/10"
        aria-hidden="true"
      />

      <div className="relative flex flex-col items-center px-5 py-10 text-center sm:px-10 sm:py-14">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#E3E9EF] bg-[#F5F8FC] dark:border-[#1C2C3A] dark:bg-[#0A141D]">
          <PackageOpen className="h-8 w-8 text-[#0B3B60] dark:text-[#38BDF8]" aria-hidden="true" />
        </div>

        <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#00875A]/10 px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#00704A] dark:bg-[#8df7c1]/10 dark:text-[#8df7c1]">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          {t('Verified sellers · Sierra Leone')}
        </span>

        <h2
          id="marketplace-empty-title"
          className="mt-3 max-w-2xl text-xl font-extrabold tracking-tight text-[#12202C] dark:text-white sm:text-3xl"
        >
          {t('The marketplace is opening its doors')}
        </h2>
        <p className="mt-2.5 max-w-2xl text-xs leading-relaxed text-[#5C6B78] dark:text-slate-300 sm:text-sm">
          {t('No products have been listed yet. Approved merchant products and verified storefronts appear here as soon as they are published — check back soon, or be one of the first sellers on ABU.')}
        </p>

        <div className="mt-6 flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-center">
          <button
            type="button"
            onClick={onStartSelling}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-[#0B3B60] px-5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#00875A] dark:bg-[#00875A] dark:hover:bg-[#00704A]"
          >
            <Store className="h-4 w-4" aria-hidden="true" />
            {t('Start selling on ABU')}
          </button>
          <button
            type="button"
            onClick={onBrowseStores}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-[#0B3B60]/25 bg-white px-5 text-xs font-bold text-[#0B3B60] transition-colors hover:border-[#0B3B60] hover:bg-[#F0F6FB] dark:border-[#38BDF8]/35 dark:bg-transparent dark:text-[#8fd3ff] dark:hover:bg-[#13222F]"
          >
            {t('Browse verified stores')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onBrowseServices}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-bold text-[#5C6B78] transition-colors hover:bg-[#F0F4F8] hover:text-[#12202C] dark:text-slate-300 dark:hover:bg-[#13222F] dark:hover:text-white"
          >
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            {t('Find artisans & services')}
          </button>
        </div>

        <p className="mt-5 text-[11px] font-semibold text-[#8A97A3] dark:text-slate-400">
          {storesLoading
            ? t('Loading verified stores…')
            : t('Every seller and storefront on ABU is reviewed before it goes live.')}
        </p>
      </div>
    </div>
  </section>
);

/** Keeps the homepage from flashing an empty state while the catalog request is in flight. */
export const MarketplaceCatalogSkeleton: React.FC = () => (
  <div
    className="mx-auto w-full max-w-[1440px] space-y-8 px-3 py-5 sm:px-6 sm:py-8"
    role="status"
  >
    <span className="sr-only">{t('Loading the marketplace catalog…')}</span>
    {[0, 1].map((section) => (
      <div key={section} aria-hidden="true">
        <div className="mb-3 h-4 w-44 animate-pulse rounded-full bg-[#EDF1F5] dark:bg-[#13222F]" />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="overflow-hidden rounded-xl border border-[#E3E9EF] bg-white shadow-[var(--shadow-card)] dark:border-[#1C2C3A] dark:bg-[#0F1B26]"
            >
              <div className="aspect-square w-full animate-pulse bg-[#EDF1F5] dark:bg-[#13222F]" />
              <div className="space-y-2 p-2.5">
                <div className="h-2 w-2/3 animate-pulse rounded-full bg-[#EDF1F5] dark:bg-[#13222F]" />
                <div className="h-2.5 w-full animate-pulse rounded-full bg-[#EDF1F5] dark:bg-[#13222F]" />
                <div className="h-4 w-1/2 animate-pulse rounded-full bg-[#EDF1F5] dark:bg-[#13222F]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
);
