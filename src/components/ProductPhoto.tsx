import React, { useState } from 'react';
import { Headphones, ShoppingBag, Smartphone, Sparkles, Sun, UtensilsCrossed } from 'lucide-react';
import type { Product } from '../types';
import { imageSrcSet, sizedImage } from '../lib/imageUrl';
import { t } from '../lib/i18n';

/** What stands in for a photo: a quiet icon of the kind of thing it is. */
export const CategoryIcon: React.FC<{ category: Product['category']; size?: string }> = ({
  category,
  size = 'w-8 h-8',
}) => {
  switch (category) {
    case 'Fashion & Footwear':
      return <Sparkles aria-hidden="true" className={`${size} text-[#0B3B60]/40 dark:text-sky-400/40`} />;
    case 'Solar & Power':
      return <Sun aria-hidden="true" className={`${size} text-[#FF6600]/40 dark:text-amber-400/40`} />;
    case 'Phones & Tablets':
      return <Smartphone aria-hidden="true" className={`${size} text-[#00875A]/40 dark:text-emerald-400/40`} />;
    case 'Electronics & Audio':
      return <Headphones aria-hidden="true" className={`${size} text-[#7A1CAC]/40 dark:text-purple-400/40`} />;
    case 'Home & Living':
    case 'Appliances & Utensils':
      return <UtensilsCrossed aria-hidden="true" className={`${size} text-[#0B3B60]/40 dark:text-orange-400/40`} />;
    default:
      return <ShoppingBag aria-hidden="true" className={`${size} text-[#5B6874]/40 dark:text-slate-400/40`} />;
  }
};

/** A product's photo filling its box, or its category's icon when there is none or it will not load. */
export const ProductPhoto: React.FC<{
  product: Product;
  /** How many pixels wide to ask the photo host for. */
  width: number;
  /** Set for a large photo, so the browser picks the size that suits the screen. */
  sizes?: string;
}> = ({ product, width, sizes }) => {
  const [failed, setFailed] = useState('');

  if (!product.image || failed === product.image) {
    return (
      <span
        role="img"
        aria-label={product.title}
        className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#F8FAFC] to-[#EDF2F7] dark:from-[#091118] dark:to-[#15222E]"
      >
        <CategoryIcon category={product.category} size={sizes ? 'w-14 h-14' : 'w-6 h-6'} />
        {sizes && (
          <span className="text-xs font-bold text-[#5B6874] dark:text-slate-400">{t(product.category)}</span>
        )}
      </span>
    );
  }

  return (
    <img
      src={sizedImage(product.image, width)}
      srcSet={sizes ? imageSrcSet(product.image) : undefined}
      sizes={sizes}
      width={width}
      height={width}
      alt={product.title}
      referrerPolicy="no-referrer"
      onError={() => setFailed(product.image)}
      className="h-full w-full object-cover object-center"
    />
  );
};
