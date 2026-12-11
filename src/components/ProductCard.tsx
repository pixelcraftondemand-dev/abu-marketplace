import React, { useState, memo } from 'react';
import { Heart, Plus, Sparkles, Sun, Smartphone, Headphones, UtensilsCrossed, ShoppingBag } from 'lucide-react';
import { Product } from '../types';

const format = (amount: number) => new Intl.NumberFormat('en-US').format(amount);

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
  const [currentImgSrc, setCurrentImgSrc] = useState(product.image);
  const [hasTriedAlternativeExt, setHasTriedAlternativeExt] = useState(false);
  const [imageError, setImageError] = useState(false);
  const soldOut = product.stockCount <= 0;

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
        return <ShoppingBag className="w-8 h-8 text-[#5A6872]/40 dark:text-slate-400/40" />;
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
      className="group relative flex h-full cursor-pointer flex-col rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00875A]"
    >
      {/* 1:1 Image Container with Strict Aspect Ratio & Zero Layout Shift */}
      <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-[#EEF1F4] dark:bg-[#0F1B26]">
        {currentImgSrc && !imageError ? (
          <img
            src={currentImgSrc}
            alt={product.title}
            referrerPolicy="no-referrer"
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={priority ? 'high' : 'auto'}
            onError={handleImageError}
            className="w-full h-full object-cover object-center transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center select-none">
            {renderCategoryFallbackIcon()}
          </div>
        )}

        {soldOut ? (
          <span className="absolute left-2.5 top-2.5 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-[#33434F]">Sold out</span>
        ) : product.discountPercent && product.discountPercent > 0 ? (
          <span className="absolute left-2.5 top-2.5 rounded-full bg-white px-2.5 py-1 text-xs font-semibold tabular-nums text-[#B23410]">
            {product.discountPercent}% off
          </span>
        ) : null}

        <button
          type="button"
          onClick={(e) => onToggleWishlist(product, e)}
          className={`absolute right-1.5 top-1.5 grid h-10 w-10 place-items-center rounded-full bg-white/90 transition-colors hover:bg-white cursor-pointer ${
            isWishlisted ? 'text-[#B23410]' : 'text-[#33434F]'
          }`}
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
        >
          <Heart className={`h-[18px] w-[18px] ${isWishlisted ? 'fill-current' : ''}`} aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-1 flex-col pt-3">
        <h3 className="line-clamp-2 text-[15px] leading-snug text-[#12202C] underline-offset-2 group-hover:underline dark:text-[#F1F5F9]">
          {product.title}
        </h3>
        <p className="mt-1 truncate text-[13px] text-[#5B6B78] dark:text-slate-400">{product.sellerName}</p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <div className="min-w-0">
            {product.originalPriceSLE > product.priceSLE && (
              <p className="truncate text-[13px] tabular-nums text-[#5B6B78] line-through dark:text-slate-400">
                <span className="sr-only">Was </span>SLE {format(product.originalPriceSLE)}
              </p>
            )}
            <p className="whitespace-nowrap text-base font-semibold tabular-nums leading-10 text-[#12202C] dark:text-white">
              SLE {format(product.priceSLE)}
            </p>
          </div>
          {!soldOut && (
            <button
              type="button"
              onClick={(e) => onAddToCart(product, e)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#C9D3DB] text-[#002541] transition-colors hover:border-[#002541] hover:bg-[#002541] hover:text-white dark:border-slate-600 dark:text-white dark:hover:bg-slate-700 cursor-pointer"
              title="Add to cart"
              aria-label="Add to cart"
            >
              <Plus className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
});

ProductCard.displayName = 'ProductCard';
