import React from 'react';
import { ArrowRight } from 'lucide-react';
import { BlueCollarService, Product } from '../types';

const price = (amount: number) => `SLE ${new Intl.NumberFormat('en-US').format(amount)}`;

/** One heading style for every band on the home page, with at most one way onward. */
export const SectionHeading: React.FC<{ title: string; action?: string; onAction?: () => void }> = ({
  title,
  action,
  onAction,
}) => (
  <div className="mb-4 flex items-baseline justify-between gap-4 sm:mb-5">
    <h2 className="min-w-0 text-xl font-semibold tracking-tight text-[#12202C] dark:text-[#F1F5F9] sm:text-2xl">
      {title}
    </h2>
    {action && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="shrink-0 whitespace-nowrap py-1 text-sm font-semibold text-[#00704A] underline-offset-4 hover:underline dark:text-[#8df7c1] cursor-pointer"
      >
        {action}
      </button>
    )}
  </div>
);

/** The single thing to look at first: what this place is, and one real item from it. */
export const HomeHero: React.FC<{
  product: Product;
  greeting?: string;
  onSelect: (product: Product) => void;
  onShopAll: () => void;
}> = ({ product, greeting, onSelect, onShopAll }) => (
  <section className="grid overflow-hidden rounded-2xl bg-[#002541] text-white md:min-h-[420px] md:grid-cols-[1.05fr_1fr]">
    <div className="flex flex-col justify-center px-6 py-8 sm:px-10 md:py-12 lg:px-14">
      {greeting && <p className="mb-3 text-sm text-[#b9d2ea]">{greeting}</p>}
      <p className="max-w-[14ch] text-[1.75rem] font-semibold leading-[1.12] tracking-tight sm:text-4xl lg:text-[3.25rem]">
        Shop Sierra Leone’s verified stores
      </p>
      <p className="mt-4 max-w-[38ch] text-[15px] leading-relaxed text-[#b9d2ea]">
        Look your order over when it arrives, then pay cash.
      </p>
      <div className="mt-6">
        <button
          type="button"
          onClick={onShopAll}
          className="h-12 rounded-full bg-white px-7 text-[15px] font-semibold text-[#002541] transition-colors hover:bg-[#e6f0f8] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white cursor-pointer"
        >
          Shop all products
        </button>
      </div>
    </div>
    <button
      type="button"
      onClick={() => onSelect(product)}
      aria-label={`View ${product.title}`}
      className="group relative aspect-[4/3] w-full overflow-hidden bg-[#0B3B60] text-left md:aspect-auto md:h-full focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white cursor-pointer"
    >
      <img
        src={product.image}
        alt=""
        referrerPolicy="no-referrer"
        fetchPriority="high"
        onError={(event) => {
          event.currentTarget.style.visibility = 'hidden';
        }}
        className="absolute inset-0 h-full w-full object-cover object-[50%_20%]"
      />
      <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 bg-gradient-to-t from-[#001526]/85 to-transparent px-5 pb-4 pt-14 text-white sm:px-6 sm:pb-5">
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold">{product.title}</span>
          <span className="mt-0.5 block truncate text-sm text-white/80">{product.sellerName}</span>
        </span>
        <span className="shrink-0 text-[15px] font-semibold tabular-nums">{price(product.priceSLE)}</span>
      </span>
    </button>
  </section>
);

/** One category: a swipeable row on phones, a single tidy row on larger screens. */
export const ProductShelf: React.FC<{
  title: string;
  products: Product[];
  onViewAll: () => void;
  renderCard: (product: Product) => React.ReactNode;
}> = ({ title, products, onViewAll, renderCard }) => (
  <section aria-label={title}>
    <SectionHeading title={title} action={`See all ${products.length}`} onAction={onViewAll} />
    <div className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-x-5 sm:overflow-visible sm:px-0 lg:grid-cols-5">
      {products.slice(0, 5).map((product, index) => (
        <div
          key={product.id}
          className={`w-[42vw] max-w-[190px] shrink-0 snap-start sm:w-auto sm:max-w-none ${index > 2 ? 'sm:hidden lg:block' : ''}`}
        >
          {renderCard(product)}
        </div>
      ))}
    </div>
  </section>
);

export const ArtisanStrip: React.FC<{
  services: BlueCollarService[];
  onBook: (service: BlueCollarService) => void;
  onViewAll: () => void;
}> = ({ services, onBook, onViewAll }) =>
  services.length === 0 ? null : (
    <section aria-label="Book an artisan">
      <SectionHeading title="Book an artisan" action="View all artisans" onAction={onViewAll} />
      <ul className="grid border-t border-[#E3E9EF] dark:border-[#1C2C3A] md:grid-cols-3 md:gap-x-8">
        {services.slice(0, 3).map((service) => (
          <li
            key={service.id}
            className="flex items-center justify-between gap-4 border-b border-[#E3E9EF] py-4 dark:border-[#1C2C3A]"
          >
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold text-[#12202C] dark:text-[#F1F5F9]">{service.providerName}</p>
              <p className="truncate text-sm text-[#5B6B78] dark:text-slate-400">{service.tradeCategory}</p>
              <p className="mt-0.5 text-sm tabular-nums text-[#12202C] dark:text-slate-200">
                Visit from {price(service.calloutFeeSLE)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onBook(service)}
              className="h-10 shrink-0 rounded-full border border-[#0B3B60] px-5 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-[#0B3B60] hover:text-white dark:border-slate-500 dark:text-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              Book
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

/** Selling is offered once, quietly, after the shopping is done. */
export const SellBand: React.FC<{ onStart: () => void }> = ({ onStart }) => (
  <section className="flex flex-col gap-4 border-t border-[#E3E9EF] pt-8 dark:border-[#1C2C3A] sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h2 className="text-lg font-semibold tracking-tight text-[#12202C] dark:text-[#F1F5F9]">Have something to sell?</h2>
      <p className="mt-1 text-[15px] text-[#5B6B78] dark:text-slate-400">Open a store, list a product or offer your trade.</p>
    </div>
    <button
      type="button"
      onClick={onStart}
      className="inline-flex h-11 items-center gap-2 self-start rounded-full border border-[#0B3B60] px-6 text-sm font-semibold text-[#0B3B60] transition-colors hover:bg-[#0B3B60] hover:text-white dark:border-slate-500 dark:text-slate-100 dark:hover:bg-slate-700 sm:self-auto cursor-pointer"
    >
      Start selling <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </button>
  </section>
);
