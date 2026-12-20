import React, { useState, memo } from 'react';
import { Heart, Plus, CheckCircle2, Sparkles, Sun, Smartphone, Headphones, UtensilsCrossed, ShoppingBag } from 'lucide-react';
import { Product } from '../types';
import { useListingPrice, useMarket } from '../lib/market';
import { CURRENCIES, countryInfo, formatAmount, formatMoney } from '../lib/westAfrica';
import { countryLabel, t } from '../lib/i18n';
import { imageSrcSet, sizedImage } from '../lib/imageUrl';
import { easedFade } from '../lib/easedGradient';

/** Navy rising from the bottom of the photo to half its height, on eased stops so it shows no edge. */
const HOVER_VIGNETTE = easedFade('to top', '0 37 65', 0.2, 0, 0, 50);

interface ProductCardProps {
  product: Product;
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product, e: React.MouseEvent) => void;
  isWishlisted: boolean;
  onToggleWishlist: (product: Product, e: React.MouseEvent) => void;
  priority?: boolean;
}

export const ProductCard: React.FC<ProductCardProps> = memo(({
  product,
  onSelect,
  onAddToCart,
  isWishlisted,
  onToggleWishlist,
  priority = false,
}) => {
  const market = useMarket();
  const price = useListingPrice(product);
  const mark = CURRENCIES[price.currency];
  // A listing from another country says where it is, since it is delivered there.
  const elsewhere = price.country !== market.country;
  const [currentImgSrc, setCurrentImgSrc] = useState(product.image);
  const [hasTriedAlternativeExt, setHasTriedAlternativeExt] = useState(false);
  const [imageError, setImageError] = useState(false);

  // If a webp image fails, try jpg format of the exact same asset before falling back to icon
  const handleImageError = () => {
    if (!hasTriedAlternativeExt) {
      setHasTriedAlternativeExt(true);
      if (currentImgSrc.endsWith('.webp')) {
        setCurrentImgSrc(currentImgSrc.replace(/\.webp$/, '.jpg'));
        return;
      } else if (currentImgSrc.endsWith('.jpg')) {
        setCurrentImgSrc(currentImgSrc.replace(/\.jpg$/, '.webp'));
        return;
      }
    }
    // When failing, render the branded category SVG placeholder specific to this product
    // (Never show a misleading photo of a different product)
    setImageError(true);
  };

  // Category Icon helper for graceful fallback placeholder
  const renderCategoryFallbackIcon = () => {
    switch (product.category) {
      case 'Fashion & Footwear':
        return <Sparkles className="w-8 h-8 text-[#0B3B60]/40 dark:text-sky-400/40" />;
      case 'Solar & Power':
        return <Sun className="w-8 h-8 text-[#FF6600]/40 dark:text-amber-400/40" />;
      case 'Phones & Tablets':
        return <Smartphone className="w-8 h-8 text-[#00875A]/40 dark:text-emerald-400/40" />;
      case 'Electronics & Audio':
        return <Headphones className="w-8 h-8 text-[#7A1CAC]/40 dark:text-purple-400/40" />;
      case 'Home & Living':
      case 'Appliances & Utensils':
        return <UtensilsCrossed className="w-8 h-8 text-[#0B3B60]/40 dark:text-orange-400/40" />;
      default:
        return <ShoppingBag className="w-8 h-8 text-[#5B6874]/40 dark:text-slate-400/40" />;
    }
  };

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`View ${product.title}`}
      onClick={() => onSelect(product)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(product);
        }
      }}
      className="group relative bg-white dark:bg-[#0F1B26] rounded-2xl border border-[#E3E9EF] dark:border-[#1C2C3A] hover:border-[#0B3B60]/60 dark:hover:border-[#38BDF8]/60 transition-all duration-300 ease-out cursor-pointer flex flex-col justify-between overflow-hidden shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card-hover)] hover:-translate-y-1 h-full"
    >
      {/* 1:1 Image Container with Strict Aspect Ratio & Zero Layout Shift */}
      <div className="relative aspect-square w-full bg-[#F4F6F8] dark:bg-[#091118] overflow-hidden flex items-center justify-center">
        {currentImgSrc && !imageError ? (
          <img
            src={sizedImage(currentImgSrc, 480)}
            srcSet={imageSrcSet(currentImgSrc, 720)}
            sizes="(min-width: 1280px) 16vw, (min-width: 1024px) 20vw, (min-width: 768px) 25vw, (min-width: 640px) 33vw, 50vw"
            width={480}
            height={480}
            alt={product.title}
            referrerPolicy="no-referrer"
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={priority ? 'high' : 'auto'}
            onError={handleImageError}
            className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.06]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#F8FAFC] to-[#EDF2F7] dark:from-[#091118] dark:to-[#15222E] p-3 text-center select-none">
            {renderCategoryFallbackIcon()}
            <span className="text-[10px] font-bold text-[#5B6874] dark:text-slate-400 mt-1 line-clamp-1">
              {t(product.category)}
            </span>
            <span className="text-[9px] text-[#8A99A8] dark:text-slate-500 line-clamp-1 max-w-[120px]">
              {product.title}
            </span>
          </div>
        )}

        {/* A quiet vignette on hover makes the photograph feel lit rather than flat. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{ backgroundImage: HOVER_VIGNETTE }}
        />

        {/* Discount Badge if available */}
        {(product.discountPercent ?? 0) > 0 && (
          <div className="absolute top-2 left-2 bg-gradient-to-r from-[#D84315] to-[#e2542a] text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full shadow-sm">
            -{product.discountPercent}%
          </div>
        )}

        {/* Minimalist Wishlist Button */}
        <button
          type="button"
          onClick={(e) => onToggleWishlist(product, e)}
          className={`absolute top-2 right-2 w-9 h-9 sm:w-7 sm:h-7 rounded-full bg-white/90 dark:bg-slate-900/90 backdrop-blur-xs hover:bg-white dark:hover:bg-slate-800 transition-all shadow-2xs cursor-pointer flex items-center justify-center active:scale-95 ${
            isWishlisted ? 'text-[#0B3B60] dark:text-[#38BDF8]' : 'text-gray-400 hover:text-[#0B3B60] dark:hover:text-[#38BDF8]'
          }`}
          aria-label={isWishlisted ? t('Remove from wishlist') : t('Add to wishlist')}
        >
          <Heart
            className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-current' : ''}`}
          />
        </button>
      </div>

      {/* Clean Details */}
      <div className="p-3 sm:p-2.5 flex flex-col justify-between flex-1">
        <div>
          {/* Subtle seller line */}
          <div className="text-[11px] sm:text-[10px] font-semibold sm:font-normal text-[#5B6874] dark:text-slate-400 truncate mb-0.5 flex items-center gap-1">
            <span className="truncate">{product.sellerName}</span>
            {product.isVerifiedSeller && (
              <CheckCircle2 className="w-3 h-3 text-[#00875A] shrink-0" />
            )}
          </div>
          {elsewhere && (
            <div className="text-[10px] text-[#5B6874] dark:text-slate-400 truncate mb-0.5">
              {countryInfo(price.country).flag}{' '}{t('Delivered in {country}', { country: countryLabel(price.country) })}
            </div>
          )}

          {/* Clean 2-line title with snug line height */}
          <h3 className="text-[15px] sm:text-[13px] font-bold sm:font-semibold text-[#1A242D] dark:text-[#F1F5F9] line-clamp-2 leading-snug group-hover:text-[#0B3B60] dark:group-hover:text-[#38BDF8] transition-colors min-h-[38px] sm:min-h-[36px]">
            {product.title}
          </h3>
        </div>

        {/* Snug price and add button row */}
        <div className="flex items-center justify-between pt-2 sm:pt-1.5 mt-1 sm:border-t border-[#F0F4F8] dark:border-[#1E2E3D] gap-1">
          <div className="flex flex-col sm:flex-row sm:items-baseline gap-0 sm:gap-1 min-w-0">
            <span className="font-extrabold text-[#0B3B60] dark:text-[#8df7c1] sm:dark:text-[#38BDF8] text-[17px] sm:text-sm tabular-nums whitespace-nowrap">
              {!mark.markAfter && (
                <span className="text-[10px] font-semibold text-[#5B6874] dark:text-slate-400 mr-0.5">{mark.mark}</span>
              )}
              {formatAmount(product.priceSLE, market.language)}
              {mark.markAfter && (
                <span className="text-[10px] font-semibold text-[#5B6874] dark:text-slate-400 ml-0.5">{mark.mark}</span>
              )}
            </span>
            {product.originalPriceSLE > product.priceSLE && (
              <span className="text-[9px] sm:text-[10px] text-[#8A99A8] dark:text-slate-400 line-through tabular-nums whitespace-nowrap hidden sm:inline">
                {formatMoney(product.originalPriceSLE, price.currency, market.language)}
              </span>
            )}
            {price.estimate && (
              <span className="text-[10px] text-[#5B6874] dark:text-slate-400 tabular-nums whitespace-nowrap" title={t('Estimate in your currency at today\'s rate')}>
                {price.estimate}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => onAddToCart(product, e)}
            className="w-10 h-10 sm:w-8 sm:h-8 rounded-full max-sm:bg-none max-sm:bg-[#00875A] bg-gradient-to-br from-[#0B3B60] to-[#002541] hover:from-[#00875A] hover:to-[#00704A] text-white flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95 shadow-sm ring-2 ring-transparent hover:ring-[#8df7c1]/40"
            title={t('Add to cart')}
            aria-label={t('Add to cart')}
          >
            <Plus className="w-5 h-5 sm:w-4 sm:h-4" strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </article>
  );
});

ProductCard.displayName = 'ProductCard';
