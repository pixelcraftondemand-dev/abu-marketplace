import React from 'react';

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
  <section className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 sm:py-8" aria-labelledby="marketplace-empty-title">
    <div className="rounded-2xl bg-[#002541] px-6 py-10 text-white sm:px-12 sm:py-16">
      <h2
        id="marketplace-empty-title"
        className="max-w-[16ch] text-[1.75rem] font-semibold leading-[1.12] tracking-tight sm:text-5xl"
      >
        The marketplace is opening its doors
      </h2>
      <p className="mt-4 max-w-[44ch] text-[15px] leading-relaxed text-[#b9d2ea]">
        {storesLoading
          ? 'Loading verified stores…'
          : 'The first products are on their way. Meet the stores already here, or book an artisan today.'}
      </p>
      <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3 text-[15px] font-semibold">
        <button
          type="button"
          onClick={onBrowseStores}
          className="h-12 rounded-full bg-white px-7 text-[#002541] transition-colors hover:bg-[#e6f0f8] cursor-pointer"
        >
          Browse verified stores
        </button>
        <button type="button" onClick={onBrowseServices} className="h-12 underline-offset-4 hover:underline cursor-pointer">
          Find an artisan
        </button>
        <button type="button" onClick={onStartSelling} className="h-12 text-[#b9d2ea] underline-offset-4 hover:text-white hover:underline cursor-pointer">
          Start selling
        </button>
      </div>
    </div>
  </section>
);

/** Keeps the homepage from flashing an empty state while the catalog request is in flight. */
export const MarketplaceCatalogSkeleton: React.FC = () => (
  <div
    className="mx-auto w-full max-w-[1280px] space-y-8 px-4 py-5 sm:px-6 sm:py-8"
    role="status"
  >
    <span className="sr-only">Loading the marketplace catalog…</span>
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
